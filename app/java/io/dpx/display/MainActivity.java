package io.dpx.display;

import android.app.Activity;
import android.content.res.AssetManager;
import android.graphics.Color;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

public class MainActivity extends Activity {
    private static final String RUNTIME_MOD_DIR = "/data/adb/dpx/app";
    private static final String[] SCRIPT_FILES = new String[] {
            "action.sh",
            "common.sh",
            "bin/dpxctl.sh",
            "bin/modes.sh",
            "bin/diag.sh",
            "bin/pace120.sh",
            "bin/holdwatch.sh",
            "bin/worker.sh"
    };

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final ExecutorService executor = Executors.newCachedThreadPool();
    private WebView webView;
    private TextView statusBanner;
    private volatile boolean rootAvailable = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        FrameLayout root = new FrameLayout(this);
        root.setOnApplyWindowInsetsListener((v, insets) -> {
            android.graphics.Insets bars = insets.getInsets(
                    WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
            v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            return insets;
        });

        webView = new WebView(this);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(false);
        settings.setDomStorageEnabled(false);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        webView.clearCache(true);
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                String url = request != null && request.getUrl() != null ? request.getUrl().toString() : "";
                return !url.startsWith("file:///android_asset/");
            }
        });
        webView.addJavascriptInterface(new KsuBridge(), "ksu");

        statusBanner = new TextView(this);
        statusBanner.setText("正在初始化零注入运行环境…");
        statusBanner.setTextColor(Color.WHITE);
        statusBanner.setBackgroundColor(Color.parseColor("#B91C1C"));
        statusBanner.setPadding(36, 28, 36, 28);
        statusBanner.setVisibility(View.GONE);

        root.addView(webView, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        root.addView(statusBanner, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.WRAP_CONTENT));
        setContentView(root);

        executor.execute(this::initializeRuntimeAndLoad);
    }

    private void initializeRuntimeAndLoad() {
        File localDir = new File(getFilesDir(), "dpx");
        try {
            extractScripts(localDir);
            String syncCmd = "mkdir -p " + RUNTIME_MOD_DIR + "/bin /data/adb/dpx/.runtime && "
                    + "chmod 700 /data/adb/dpx /data/adb/dpx/.runtime && "
                    + "cp -f " + shellQuote(localDir.getAbsolutePath()) + "/*.sh " + RUNTIME_MOD_DIR + "/ && "
                    + "cp -f " + shellQuote(localDir.getAbsolutePath()) + "/bin/*.sh " + RUNTIME_MOD_DIR + "/bin/ && "
                    + "chmod 755 " + RUNTIME_MOD_DIR + "/*.sh " + RUNTIME_MOD_DIR + "/bin/*.sh";
            ExecResult result = runSuCommand(syncCmd, 15);
            rootAvailable = (result.exitCode == 0);
            mainHandler.post(() -> {
                if (!rootAvailable) {
                    statusBanner.setText("未获取到 Root 权限（su 失败），请先在 KernelSU / Magisk 中授权本应用后重新打开。\n"
                            + result.stderr.trim());
                    statusBanner.setVisibility(View.VISIBLE);
                } else {
                    statusBanner.setVisibility(View.GONE);
                }
                webView.loadUrl("file:///android_asset/webroot/index.html");
            });
        } catch (Exception e) {
            mainHandler.post(() -> {
                statusBanner.setText("初始化运行脚本失败：" + e.getMessage());
                statusBanner.setVisibility(View.VISIBLE);
                webView.loadUrl("file:///android_asset/webroot/index.html");
            });
        }
    }

    private void extractScripts(File targetDir) throws IOException {
        AssetManager assets = getAssets();
        for (String rel : SCRIPT_FILES) {
            File out = new File(targetDir, rel);
            File parent = out.getParentFile();
            if (parent != null && !parent.exists() && !parent.mkdirs()) {
                throw new IOException("无法创建目录: " + parent.getAbsolutePath());
            }
            try (InputStream in = assets.open("dpx/" + rel);
                 FileOutputStream fos = new FileOutputStream(out)) {
                byte[] buf = new byte[8192];
                int n;
                while ((n = in.read(buf)) > 0) {
                    fos.write(buf, 0, n);
                }
            }
        }
    }

    private static String shellQuote(String s) {
        return "'" + s.replace("'", "'\"'\"'") + "'";
    }

    private static final class ExecResult {
        final int exitCode;
        final String stdout;
        final String stderr;

        ExecResult(int exitCode, String stdout, String stderr) {
            this.exitCode = exitCode;
            this.stdout = stdout;
            this.stderr = stderr;
        }
    }

    private ExecResult runSuCommand(String command, int timeoutSeconds) {
        Process process = null;
        try {
            process = new ProcessBuilder("su", "-c", command).start();
            final InputStream outStream = process.getInputStream();
            final InputStream errStream = process.getErrorStream();
            final ByteArrayOutputStream outBuf = new ByteArrayOutputStream();
            final ByteArrayOutputStream errBuf = new ByteArrayOutputStream();

            Thread tOut = new Thread(() -> drain(outStream, outBuf), "dpx-stdout");
            Thread tErr = new Thread(() -> drain(errStream, errBuf), "dpx-stderr");
            tOut.start();
            tErr.start();

            boolean finished = process.waitFor(timeoutSeconds, TimeUnit.SECONDS);
            if (!finished) {
                process.destroyForcibly();
                tOut.join(1000);
                tErr.join(1000);
                return new ExecResult(124,
                        outBuf.toString(StandardCharsets.UTF_8.name()),
                        "命令执行超时（" + timeoutSeconds + " 秒）");
            }
            tOut.join(2000);
            tErr.join(2000);
            return new ExecResult(
                    process.exitValue(),
                    outBuf.toString(StandardCharsets.UTF_8.name()),
                    errBuf.toString(StandardCharsets.UTF_8.name()));
        } catch (Exception e) {
            return new ExecResult(1, "", String.valueOf(e.getMessage()));
        } finally {
            if (process != null) {
                process.destroy();
            }
        }
    }

    private static void drain(InputStream in, ByteArrayOutputStream out) {
        byte[] buf = new byte[4096];
        try {
            int n;
            while ((n = in.read(buf)) != -1) {
                out.write(buf, 0, n);
            }
        } catch (IOException ignored) {
        }
    }

    public final class KsuBridge {
        @JavascriptInterface
        public String modDir() {
            return RUNTIME_MOD_DIR;
        }

        @JavascriptInterface
        public void exec(String cmd, String optionsJson, String callbackName) {
            if (callbackName == null || !callbackName.matches("[A-Za-z0-9_]+")) {
                return;
            }
            executor.execute(() -> {
                ExecResult r = rootAvailable
                        ? runSuCommand(cmd, 85)
                        : new ExecResult(1, "", "未获取到 Root 权限");
                String js = "javascript:(function(){var cb=window[" + JSONObject.quote(callbackName)
                        + "];if(typeof cb==='function'){cb(" + r.exitCode + ","
                        + JSONObject.quote(r.stdout) + "," + JSONObject.quote(r.stderr) + ");}})();";
                mainHandler.post(() -> {
                    if (webView != null) {
                        webView.evaluateJavascript(js, null);
                    }
                });
            });
        }

        @JavascriptInterface
        public void toast(String msg) {
            if (msg == null) return;
            mainHandler.post(() -> Toast.makeText(MainActivity.this, msg, Toast.LENGTH_SHORT).show());
        }
    }

    @Override
    protected void onDestroy() {
        executor.shutdownNow();
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
