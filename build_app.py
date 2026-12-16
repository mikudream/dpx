from pathlib import Path
import hashlib
import os
import shutil
import subprocess
import zipfile

ROOT = Path(__file__).resolve().parent
APP = ROOT / 'app'
SRC = ROOT / 'src'
BUILD = APP / 'build'
DIST = ROOT / 'dist'

def require_env(name):
    value = os.environ.get(name)
    if not value:
        raise SystemExit(f'Missing required environment variable: {name}')
    return value


jdk_home = os.environ.get('JAVA_HOME')
if not jdk_home:
    javac = shutil.which('javac')
    if not javac:
        raise SystemExit('Set JAVA_HOME or add javac (JDK 11+) to PATH')
    jdk_home = str(Path(javac).resolve().parent.parent)
JDK_HOME = Path(jdk_home)
JDK_BIN = JDK_HOME / 'bin'
sdk_home = os.environ.get('ANDROID_HOME') or os.environ.get('ANDROID_SDK_ROOT')
if not sdk_home:
    raise SystemExit('Set ANDROID_HOME or ANDROID_SDK_ROOT to the Android SDK')
SDK = Path(sdk_home)
BUILD_TOOLS = Path(os.environ.get('DPX_BUILD_TOOLS', SDK / 'build-tools' / '35.0.0'))
ANDROID_JAR = Path(os.environ.get('DPX_ANDROID_JAR', SDK / 'platforms' / 'android-36' / 'android.jar'))

suffix = '.exe' if os.name == 'nt' else ''
AAPT2 = BUILD_TOOLS / ('aapt2' + suffix)
D8 = BUILD_TOOLS / ('d8' + ('.bat' if os.name == 'nt' else ''))
ZIPALIGN = BUILD_TOOLS / ('zipalign' + suffix)
APKSIGNER = BUILD_TOOLS / ('apksigner' + ('.bat' if os.name == 'nt' else ''))
JAVAC = JDK_BIN / ('javac' + suffix)
KEYTOOL = JDK_BIN / ('keytool' + suffix)

# Signing material and passwords are local inputs, never committed to source.
KEYSTORE = Path(os.environ.get('DPX_KEYSTORE', APP / 'dpx-local.jks')).expanduser()
KEY_ALIAS = os.environ.get('DPX_KEY_ALIAS', 'dpx')
require_env('DPX_KEY_PASSWORD')
require_env('DPX_STORE_PASSWORD')

ENV = os.environ.copy()
ENV['JAVA_HOME'] = str(JDK_HOME)
ENV['PATH'] = f"{JDK_BIN};{BUILD_TOOLS};{ENV.get('PATH', '')}"


def run(cmd):
    print('+', ' '.join(str(c) for c in cmd))
    subprocess.run([str(c) for c in cmd], check=True, env=ENV)


def stage_assets(assets_dir: Path):
    dpx_dir = assets_dir / 'dpx'
    for rel in (
        'action.sh',
        'common.sh',
        'bin/dpxctl.sh',
        'bin/modes.sh',
        'bin/diag.sh',
        'bin/pace120.sh',
        'bin/holdwatch.sh',
        'bin/worker.sh',
    ):
        dst = dpx_dir / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        dst.write_bytes((SRC / rel).read_bytes().replace(b'\r\n', b'\n'))
    web_dst = assets_dir / 'webroot' / 'index.html'
    web_dst.parent.mkdir(parents=True, exist_ok=True)
    web_dst.write_bytes((SRC / 'webroot' / 'index.html').read_bytes().replace(b'\r\n', b'\n'))


def main():
    for tool in (AAPT2, D8, ZIPALIGN, APKSIGNER, JAVAC, KEYTOOL, ANDROID_JAR):
        assert tool.exists(), f'Missing toolchain file: {tool}'

    if BUILD.exists():
        shutil.rmtree(BUILD)
    res_flat = BUILD / 'res_flat'
    gen_java = BUILD / 'gen'
    classes = BUILD / 'classes'
    dex_dir = BUILD / 'dex'
    assets_dir = BUILD / 'assets'
    for d in (res_flat, gen_java, classes, dex_dir, assets_dir, DIST):
        d.mkdir(parents=True, exist_ok=True)

    stage_assets(assets_dir)

    if not KEYSTORE.exists():
        run([
            KEYTOOL, '-genkeypair', '-v',
            '-keystore', KEYSTORE,
            '-storepass:env', 'DPX_STORE_PASSWORD',
            '-keypass:env', 'DPX_KEY_PASSWORD',
            '-alias', KEY_ALIAS,
            '-keyalg', 'RSA',
            '-keysize', '2048',
            '-validity', '10000',
            '-dname', 'CN=DPX, OU=DPX, O=DPX, L=Local, S=Local, C=CN',
        ])

    run([AAPT2, 'compile', '--dir', APP / 'res', '-o', res_flat])
    flat_files = sorted(res_flat.glob('*.flat'))
    assert flat_files, 'No compiled resources produced'

    unaligned = BUILD / 'app-unaligned.apk'
    link_cmd = [
        AAPT2, 'link',
        '--manifest', APP / 'AndroidManifest.xml',
        '-I', ANDROID_JAR,
        '--java', gen_java,
        '-A', assets_dir,
        '-o', unaligned,
    ] + flat_files
    run(link_cmd)

    java_files = sorted((APP / 'java').rglob('*.java')) + sorted(gen_java.rglob('*.java'))
    run([
        JAVAC,
        '--release', '11',
        '-encoding', 'UTF-8',
        '-cp', ANDROID_JAR,
        '-d', classes,
    ] + java_files)

    class_files = sorted(classes.rglob('*.class'))
    run([
        D8,
        '--min-api', '31',
        '--lib', ANDROID_JAR,
        '--output', dex_dir,
    ] + class_files)
    classes_dex = dex_dir / 'classes.dex'
    assert classes_dex.exists(), 'Missing classes.dex'

    with zipfile.ZipFile(unaligned, 'a', zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        zf.write(classes_dex, 'classes.dex')

    aligned = BUILD / 'app-aligned.apk'
    run([ZIPALIGN, '-p', '-f', '4', unaligned, aligned])

    target = DIST / 'dpx_v2.0.apk'
    run([
        APKSIGNER, 'sign',
        '--ks', KEYSTORE,
        '--ks-key-alias', KEY_ALIAS,
        '--ks-pass', 'env:DPX_STORE_PASSWORD',
        '--key-pass', 'env:DPX_KEY_PASSWORD',
        '--out', target,
        aligned,
    ])
    run([APKSIGNER, 'verify', '--verbose', target])

    digest = hashlib.sha256(target.read_bytes()).hexdigest()
    size = target.stat().st_size
    print(f'{target} ({size} bytes)\nSHA256 {digest}')

    # Update dist/SHA256.txt preserving or refreshing v2.0 entries
    lines = []
    zip_file = DIST / 'dpx_v2.0.zip'
    if zip_file.exists():
        z_digest = hashlib.sha256(zip_file.read_bytes()).hexdigest()
        lines.append(f'{z_digest}  {zip_file.name}')
    lines.append(f'{digest}  {target.name}')
    (DIST / 'SHA256.txt').write_text('\n'.join(lines) + '\n', encoding='utf-8')


if __name__ == '__main__':
    main()
