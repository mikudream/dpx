# 外接屏幕高刷解锁 2.0（预览）

这是 2.0 实验性版本，**仅针对已实测的 Redmi K90 Pro Max / Android 17 / HyperOS OS4.0.6.0.XPMCNXM**，不是通用 Android 高刷模块。

## 变化

- 移除 Frida 注入器和 agent，改用高通显示属性、`max_bpp` 与软 HPD 重握手切换外屏模式，并由 DRM 实际输出核验。
- 调度绕行继续使用 SurfaceFlinger AIDL 调试调用；自动偏好默认开启，适用于任意实际匹配保持目标的档位，可关闭或暂停。高于内屏刷新率的档位，内容节奏仍可能以内屏 120Hz 为上限。
- 新增独立 App 预览 `io.dpx.display`，内置零注入脚本与 WebUI，需要另外由 KernelSU / Magisk 授权 Root。模块与 App 共用 `/data/adb/dpx` 状态目录。
- 模块 ZIP 只含 14 个条目，不再携带 frida-inject 或签名私钥。

## 验证与风险

开发记录：隔离目录实机验证了 1440p120/30bpp、1440p144/24bpp 切换、绕行、守护交接和停止清理。APK 已验证签名、安装和启动，完整 Root 授权后的独立 App 操作尚未验收。模式切换会触发短暂断连/重连，可能黑屏或重排画面；未知固件或其他显示器未经验证。

移除 Frida 只是减少一类注入特征，不代表不会被 Root/反作弊检测，也不保证所有游戏稳定满帧。先阅读 [README](https://github.com/mikudream/dpx#readme) 与 [验证范围](https://github.com/mikudream/dpx/blob/main/docs/VALIDATION.md) 再使用。保留旧版安装包和可重启恢复手段。

## 文件与校验

- `dpx_v2.0.zip`：Root 模块。
- `dpx_v2.0.apk`：独立 App 预览。
- `SHA256.txt`：两项产物校验和。

SHA-256：

```text
0e196c7b78dff21d5efd877700eb0bc499a9ee26358b7b3b4104d0bc36bb918f  dpx_v2.0.zip
915865ce3fb6a0fa848aec272e492ce5841606adf2ecfc038fe67956d934d508  dpx_v2.0.apk
```

思路参考：[OPlusAutoHR](https://github.com/Kimuinaii/OPlusAutoHR/releases) 与[酷安原帖](https://www.coolapk.com/feed/73477243)。原始 DPX 包来源及第三方声明见仓库 THIRD_PARTY_NOTICES.md。
