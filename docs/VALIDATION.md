# 2.0 实测与验证范围

## 结论

2.0 已完成模块打包、APK 签名核验和隔离目录实机验证，并做了同步前的主机回归。它是实验性预览，**不是所有功能已经在正式安装包上完成验收**。本文区分已观察结果、仅模拟覆盖和待验证项。

## 2.0 零注入实机记录

环境：Redmi K90 Pro Max（myron），Android 17 / HyperOS OS4.0.6.0.XPMCNXM，外接 ViewSonic VX2758-2K-PRO。记录来源为本地开发日志 `AGY-v2.0零注入与App打包说明.md`，未随此仓库发布手机数据。

### 已验证

- Android `sh -n` 检查隔离目录中的 10 个 Shell 脚本通过。
- 零注入隔离目录 `/data/local/tmp/dpx-v2-test/`：
  - 切至 2560×1440@120Hz、30bpp，DRM 输出匹配；内屏调度绕行状态为 on，无 frida-inject 进程，holdwatch 发布 ready。
  - 切至 2560×1440@144Hz、24bpp，保持成功，守护就绪记录更新为新代号。
  - `action.sh stop` 成功，`vendor.display.hdmi_cfg_idx` 清空，hold、watch.ready 删除，forcedPacesetterDisplayId 返回 nullopt。
- `python package.py` 产出 14 条目 `dpx_v2.0.zip`，零注入布局与 LF 检查通过；SHA-256 `0e196c7b78dff21d5efd877700eb0bc499a9ee26358b7b3b4104d0bc36bb918f`。同步后在公开树复跑仍得到相同哈希。
- APK `io.dpx.display` 2.0（versionCode 200，minSdk 31，targetSdk 35）：aapt2 元数据读取正常，apksigner 验证 v3 签名有效；发布 APK 的 SHA-256 为 `915865ce3fb6a0fa848aec272e492ce5841606adf2ecfc038fe67956d934d508`。脱敏构建脚本已在临时目录以本地 JDK、SDK 与 keystore 成功重建并验证签名；重建版哈希不同，不作为已发布 APK 哈希。
- APK 安装并启动，进程存活；当时 KernelSU 尚未向该 App 手动授予 Root，脚本同步/完整 App 操作未完成验收。

### 同步时重新运行的主机回归（2026-12-16）

- `bash tests.sh`：Shell 语法、带宽/EDID、外屏模式隔离和守护锁测试通过。
- `bash test-auto.sh`：默认全档位自动偏好、手动暂停、SF身份、其他覆盖、未知状态、恢复、失败限频、停止/启动清理通过。
- `bash test-lifecycle.sh`：独立清理、失败重试、未确认摘钩宿主不终止、假/旧守护拒绝、卸载属性恢复通过；Windows Git Bash 无 Linux flock 分支，真实 flock 测试显式 SKIP。
- `node test-web.cjs`：四路读取、兼容状态、偏好、暂停、保护、超时后一次性只读恢复与回调清理通过。
- 旧 `test-agents.cjs` 只针对已删除的 Frida agent，保留在 1.x 历史标签，不再属于 2.0 测试命令。
- Android 真实锁交接测试（`test-watch-android.sh`）属于开发期实机记录；2.0 未在公开树重演。此前 1.x 版本已通过该隔离测试。

这些主机测试使用 mock 替换 Android 设备接口，不执行真实显示属性写入，不替代完整的安装/切换/拔屏测试。

## 当前实现边界

### 模式切换

2.0 写入 `vendor.display.hdmi_cfg_idx`、`drm_dp/max_bpp` 并做 `hpd 0→1` 重握手，以 DRM 读数确认结果。它不再像 1.x 那样通过固件指纹限制切档，只要求目标节点可写。因此，写入成功和模式得到确认是该路径的验证方式，不能据此推断在未知固件上执行同样安全。

- 1.x 支持过的其他分辨率/位深、不同扩展坞、其他驱动版本没有在 2.0 完整复验。
- HDMI 像素时钟默认上限是估算假设，不是设备端 TMDS/色度采样实测。
- 软 HPD 会短暂断开输出，可能黑屏或改变系统显示布局；当前清理成功不等于任何强杀都能自动恢复。
- App 和模块共享状态的优势已经实现，但跨模块替换升级、旧记录、旧偏好迁移需继续验收；热替换脚本前应停止保持。

### 调度绕行

1.1 起默认对任意保持档位应用内屏调度（实际码流与hold目标及bpp匹配），2.0继续该行为。已验证的记录主要来自 120Hz：应用/合成 VSync 从约16.67ms 降回约8.33ms，跨锁屏和ExtBridge场景有效。**高刷档位的物理输出与内容调度不是一回事**：144Hz 外屏在使用内屏调度时可能最高按约120fps节奏输出内容，不能宣称内容稳定144fps；60/100/144Hz绕行仍缺完整实机验收。

### 独立 App

App 源码与构建脚本已公开，签名私钥、密码不入仓库。当前分发 APK 使用固定签名，自行构建需使用自己的密钥，签名变化时不能直接覆盖安装。App 是预览功能，不应假设已获得所有 Root 管理器的授权或后台保活行为。

## 待补验收

1. 公开2.0 ZIP正式安装与正常重启后的切换、绕行、停止。
2. App授予Root后独立切换、守护、清理及与模块共存。
3. 60/100/144Hz绕行、长时游戏/视频、能耗、多次锁屏以及广谱扩展坞/显示器兼容。
4. 异常退出、卡死、断电或强杀后的属性/覆盖恢复；当前主要验证正常停止与守护清理。
5. 未验证任何反作弊兼容性；不保证防检测、账号安全或对所有游戏无影响。

此文档不宣称完整覆盖所有边界，也不将主机制造商未公开接口视为稳定 API。

## 2.0 UI 对齐补充记录（2026-12-17）

- `src/webroot/index.html` 与 `test-web.cjs` 对齐 NativeDesk 的分组刷新率选择器（位深 Tab、分辨率分组卡片、4 列刷新率网格、超预算禁用与 `<720p` 低分辨率折叠）。
- 重新构建并通过校验：`dpx_v2.0.zip`（SHA-256 `48277ce3987a752ee0c8147a0c2751fdd6e718af76124196304896d538c3b177`）与 `dpx_v2.0.apk`（`apksigner verify` v3 签名通过，SHA-256 `a0976a09b85178a9537acdb94ab86802224e8b9ea7102ec00f776532ffe35926`）；静态核验 ZIP 与 APK 内 `index.html` 字节一致、无 `innerHTML`、保留暗色样式与 2 个 `<details>`。
- 未运行与待实机复验项：当前 Windows 环境未安装 Node.js，更新后的 `test-web.cjs` 尚未本地运行；未连接 K90PM 实机复看重构后的 WebUI / App 界面渲染。
