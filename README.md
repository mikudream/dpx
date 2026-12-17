# 外接屏幕高刷解锁（DPX）

面向已验证 Redmi / HyperOS 设备的实验性 Root 工具：在 Android 外接显示器上选择分辨率、刷新率和 8/10bit 位深，保持目标模式，并为复现到的内容帧率减半问题提供可关闭的调度绕行。

**当前源码版本：2.0（versionCode 200）** · 独立 App 预览 · Root required

作者显示：**月见里幽瞳、DeepSeekFlash、GPT-6.1-sol**。

[下载发布包](https://github.com/mikudream/dpx/releases) · [测试与限制](docs/VALIDATION.md) · [致谢与第三方声明](THIRD_PARTY_NOTICES.md)

> 2.0 是实验性分支。公开状态以本说明和 `docs/VALIDATION.md` 为准；1.0 / 1.1 已发布版本保留在历史标签中，使用 Frida 注入，不等同于 2.0 的实现。

## 先看适用范围

| 项目 | 当前情况 |
|---|---|
| 实测设备 | Redmi K90 Pro Max，代号 `myron` |
| 实测固件 | Android 17 / HyperOS `OS4.0.6.0.XPMCNXM` |
| 实测显示器 | ViewSonic VX2758-2K-PRO |
| 实机 Root | KernelSU；其他 Root 管理器未完整验收 |
| 模式切换已验证 | 2560×1440@120Hz/30bpp、2560×1440@144Hz/24bpp |
| 调度绕行 | SF 指纹核验仍限定已知固件；已复现内容减半是特定设备/固件上的现象 |
| 独立 App | 最低 SDK 31，已安装；完整 Root 授权后的操作链尚待补验 |

**不是通用 Android 高刷工具。** 不保证适用于其他机型、Android 版本、SoC、扩展坞、显示器或全部应用，也不保证各种娱乐、游戏和反作弊场景。2.0 不再校验模式切换的固件指纹来阻止调用，只检查所需节点是否可写；这降低了适配门槛，也意味着在未经验证的设备上尝试可能失败或扰动显示，建议先备份、准备重启恢复手段。

## 2.0 的变化

### 不再注入 Frida

1.x 通过 Frida 注入 SurfaceFlinger 与厂商 composer，再调用内部显示模式接口。2.0 删除了 `frida-inject` 和两个 agent，改用本机已验证的高通 HAL 属性路径：

1. 写 `drm_dp/max_bpp` 设置最大位深；
2. 写 `vendor.display.hdmi_cfg_idx`（`W:H:Hz`）选择输出模式；
3. 写 `drm_dp/hpd` 执行软断开重连；
4. 通过 DRM 实际码流核对分辨率、刷新率和位深。

包内不再附带注入器，ZIP 体积约 24KB、14 个条目。**零 Frida 注入不代表零特权操作**：模式选择仍依赖厂商私有属性，调度绕行仍使用 SurfaceFlinger AIDL 调试调用。它可能帮助降低特定注入检测风险，但不能保证绕过 Root、ADB 或其他反作弊检测。

软 HPD 会短暂断开外接显示（项目记录约 1 秒），期间可能黑屏、重排显示或打断正在显示的内容。它也不是所有扩展坞都支持的无感切换方式。

### 调度绕行适用范围扩大

从 1.1 起，绕行偏好默认开启，并适用于**任意实际匹配保持目标的档位**，不再只限 120Hz；仍不会开机自动切档。守护只在偏好开启、存在匹配保持、外屏已连接且用户未暂停自动应用时尝试恢复内屏调度。

这仍是对厂商时间线行为的绕行，不是根因修复。**指定内屏（最高120Hz）为调度主屏后，144Hz外屏的物理输出仍可保持144Hz，但内容节奏可能最多约120fps。** 60/100Hz 下绕行实际效果、全部游戏体验与功耗尚未完整验证。可在 WebUI 暂停本次自动应用，或关闭自动偏好。

### 独立 App 预览与分组刷新率列表

新增 `app/` 与 `build_app.py`，生成独立的 `io.dpx.display` APK。它内置零注入脚本与 WebUI，通过 `su` 将脚本同步到 `/data/adb/dpx/app/`，再以 `ksu` 桥调用，适合不想把整个功能只放模块目录的使用方式。

WebUI 与独立 App 共用的模式选择器已对齐 NativeDesk 的展示方式：按位深分段 Tab（`8-bit (24bpp)` / `10-bit (30bpp)` / `全部位深`）展示上限与可用数量，按分辨率卡片（含 `4K UHD`、`2K QHD`、`1080P` 等标签）以 4 列网格平铺刷新率芯片与像素时钟，并标出超预算禁用项、默认折叠 `<720p` 低分辨率组。

App 使用独立签名。当前仓库**不包含签名私钥或密码**，自行构建需要提供自己的 keystore；不同签名不能直接覆盖官方 APK 安装。首次使用需要在 KernelSU / Magisk 中为本 App 授权 Root，否则会显示权限提示。已记录安装与启动成功，但完整授权后独立运行仍需实机验收；模块仍提供开机早期 vendor 属性设置，两者配合效果更完整。

### 状态目录

模块与 App 使用共享的 `/data/adb/dpx` 保存偏好和运行时状态；旧的模块目录偏好会在启动脚本中尝试迁移。日志和状态不随源码仓库发布。

## 使用

1. 确认设备与风险承受范围。**1.x → 2.0 属于切换实现方式，建议保留旧版回退包、备份并在可重启的测试环境使用。**
2. 从 Releases 下载 `dpx_v2.0.zip`，在 KernelSU（已实测；其他管理器未完整验收）安装并正常重启。也可下载 `dpx_v2.0.apk` 并授予 Root 后作为独立前端使用。
3. 接上显示器，在 WebUI 选择档位并“切换参数”，或由模块“执行”自动按链路/EDID选档。
4. 需要时在 WebUI 查看或调整自动调度偏好、暂停本次绕行，或停止保持。停止会尝试撤销调度、清除 `vendor.display.hdmi_cfg_idx` 并恢复原 `max_bpp`。

```sh
# 指定档位并保持（W H Hz BPP，24=8bit，30=10bit）
sh /data/adb/modules/dpx/bin/dpxctl.sh apply 2560 1440 120 24

# 自动调度偏好（默认开启；可显式关闭）
sh /data/adb/modules/dpx/bin/dpxctl.sh pace120 preference off
sh /data/adb/modules/dpx/bin/dpxctl.sh pace120 preference on

# 手动绕行与只读状态
sh /data/adb/modules/dpx/bin/dpxctl.sh pace120 on
sh /data/adb/modules/dpx/bin/dpxctl.sh pace120 off
sh /data/adb/modules/dpx/bin/dpxctl.sh pace120 status
sh /data/adb/modules/dpx/bin/dpxctl.sh selfcheck

# 停止保持并尝试清理
sh /data/adb/modules/dpx/action.sh stop
```

WebUI 中“手动撤销”会暂停当前保持的自动应用，避免守护立刻重开；新的用户切档或重新偏好开启可解除暂停。停止、断屏自动清理、换档、重试与状态显示的具体行为见 [验证说明](docs/VALIDATION.md)。

## 目前的缺陷与限制

- `vendor.display.hdmi_cfg_idx` 是厂商内部属性，2.0 的模式切换只在已验证设备上实测；写入成功必须再以 DRM 实际码流确认。不要在未知固件上反复触发 HPD。
- 旧开发版的 owner 格式热替换、部分配置跨升级迁移仍有限制；优先正常重启升级，不要把任意目录的旧状态直接当作新格式覆盖记录。
- 输出受 EDID、DP 带宽、扩展坞和像素时钟假设影响。默认扩展坞上限是估算配置，不是自动识别/认证；10bit 的 DRM bpp 读数不等于显示器端 RGB/4:4:4 确认。
- 尚未完成：正式 2.0 包的独立 App 全 Root 流程、长时间游戏/视频、ExtBridge 与所有换档组合、能耗、全部亮灭屏次数，以及 60/100Hz 调度绕行实机覆盖。
- 不提供防检测/隐藏 Root 功能，也不对系统稳定性、数据损失、账号风险或硬件兼容性作保证。详见 [VALIDATION](docs/VALIDATION.md)。

## 致谢与思路来源

特别感谢用户指定的参考：

- [Kimuinaii/OPlusAutoHR](https://github.com/Kimuinaii/OPlusAutoHR) — [Releases](https://github.com/Kimuinaii/OPlusAutoHR/releases)，Source Available 非商业许可。
- 酷安 **苦力小怕** 的 [《米欧真加投屏高刷设置模块》](https://www.coolapk.com/feed/73477243)。原帖署名包括 Kimu、苦力小怕、念来过倒别你叫和 ChatGPT。

这些项目启发了物理输出、HWC/SF 模式与内容调度分层的排查思路。本仓库是本机固件上的独立实现与研究记录，**不是 OPlusAutoHR 官方版本**，不宣称复制了其全部方案或具备同等通用兼容性。其许可与来源详见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

同时感谢用户提供的最初 DPX v2.0 原包（原署名 **Eta**）及开发过程中的真机测试。1.x 曾包含 Frida，已由本仓库的早期标签与历史记录保留其许可归属；**2.0 当前源码和包不再包含 Frida、frida-inject 或相关 agent**。

## 本地构建与测试

需要 Python 3、Bash、Node.js（测试用）和 Android 构建工具。模块打包只用 Python 标准库：

```sh
python package.py
```

会生成 `dist/dpx_v2.0.zip`，校验 14 个条目、LF、权限、版本及零注入布局。

构建 APK 需要设置 JDK、Android SDK 和本地签名变量；仓库不包含默认密码与私钥：

```sh
export JAVA_HOME=/path/to/jdk
export ANDROID_HOME=/path/to/android-sdk
export DPX_KEYSTORE=/secure/path/to/local.jks
export DPX_KEY_ALIAS=dpx
export DPX_STORE_PASSWORD='your-store-password'
export DPX_KEY_PASSWORD='your-key-password'
python build_app.py
```

`DPX_BUILD_TOOLS`、`DPX_ANDROID_JAR` 可覆盖默认的 Build-Tools 35.0.0 与 Android 36 平台路径。APK 源为 Java 11 兼容字节码，目标 SDK 35，minSdk 31。生成的产物与代码改动可能影响签名哈希，不应当作与其他维护者一致的发布签名。

测试命令：

```sh
bash tests.sh
bash test-auto.sh
bash test-lifecycle.sh
node test-web.cjs
```

2.0 删除 agent 后，旧的 Frida agent 协议测试不再适用，已从当前树移除；1.x 的历史测试可在历史标签查看。测试覆盖的是脚本逻辑、状态机、清理、网页交互和对 Android 行为的模拟，不等同于实机全流程（见验证文档）。发布账本不含手机转储、日志或备份。
