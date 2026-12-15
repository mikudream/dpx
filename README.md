# 外接屏幕高刷解锁（DPX）

针对已验证的 Redmi / HyperOS 固件，控制 Android 外接显示器的分辨率、刷新率和位深，并提供外屏任意档位保持期间默认启用的内屏 120Hz 调度绕行。

**版本 1.1 · Root 模块 · 实验性发布**

作者显示：**月见里幽瞳、DeepSeekFlash、GPT-6.1-sol**。

[下载发布包](https://github.com/mikudream/dpx/releases) · [测试与限制](docs/VALIDATION.md) · [致谢与第三方声明](THIRD_PARTY_NOTICES.md)

## 目前实际支持到哪里

| 项目 | 当前范围 |
|---|---|
| 已验证设备 | Redmi K90 Pro Max，代号 `myron` |
| 已验证固件 | Android 17 / HyperOS `OS4.0.6.0.XPMCNXM` |
| 显示器 | ViewSonic VX2758-2K-PRO |
| 链路样本 | 扩展坞 DP 4 lane × 5400 Mbps，HDMI 输出样本 |
| Root 管理器 | 实机使用 KernelSU；没有完成所有其他管理器的安装验收 |
| 扩展显示 | 测过镜像、ExtBridge 虚拟扩展显示；不代表所有版本与拓扑 |

固件指纹、原生符号与对象偏移存在严格限制。**不是面向所有 Android、所有小米或所有高通设备的通用解锁模块。** 不匹配的系统可能直接拒绝工作。不要通过删除核验来强行适配其他固件。

## 功能

- 根据实际 DP 链路与 EDID 选择档位；默认先保分辨率，再选刷新率。
- WebUI 手动选择分辨率、刷新率和 8bit / 10bit 档位。
- 切换结果同时核对当前请求、HWC config 与 DRM 实际输出，成功后进入保持。
- 短时重连尝试恢复目标；连续确认断开至少 30 秒后尝试停止、摘钩和撤销调度覆盖。
- 外屏任意档位保持期间默认启用内屏 120Hz 调度绕行（可手动撤销暂停本次或关闭自动偏好）。
- WebUI 独立显示实际状态和偏好；提供诊断、原始读数与错误输出。
- 最新代码加入守护就绪握手、独立清理和网页命令超时后的只读重查。

## 为什么显示 120Hz，内容却只有约 60fps

本机复现过：DRM 与 SF 模式仍为 120Hz，预测周期约 8.33ms，但软件 `VSYNC-app`、`VSYNC-sf` 以及多个系统界面的图层帧节奏约 16.67ms。锁屏亮屏和外屏成为调度主屏与此相关；ExtBridge 不是复现的必要条件。

本模块的绕行使用已核验的 SurfaceFlinger AIDL 调试接口，**临时指定内屏作为调度主屏**。固定物理外屏 120Hz 的开关对照中，应用/合成派发由约 16.67ms 恢复到约 8.33ms；撤销后问题重现。ExtBridge 开启时，内屏和虚拟扩展屏上的测试动画也有同样改善，用户确认流畅度恢复。

这是针对验证环境的**绕行**，没有直接修复厂商 timeline 算法，不修改 DMD 投票，不注入 `system_server`。面板刷新率、SF 上报、虚拟屏标称刷新率都不是应用实际 FPS。上述结果也不代表所有游戏稳定满帧。

## 使用

1. 从 Releases 下载 `dpx_v1.1.zip`，通过模块管理器安装并正常重启。
2. 接上显示器。在模块点击“执行”自动选档，或打开 WebUI 手动选择。
3. 任意档位保持成功后默认启用内屏 120Hz 调度绕行；可在 WebUI 手动撤销（暂停本次保持）或关闭自动偏好。
4. 不使用时停止保持，或按需要撤销绕行。

| 行为 | 说明 |
|---|---|
| 自动偏好默认开启 | 任意档位保持（60/100/120/144Hz 等）且实际码流匹配即自动应用 |
| 用户关闭偏好后 | 写入 `0` 并撤销当前覆盖，重启后保持关闭，不再自动应用 |
| 手动撤销 | 恢复自动调度，暂停本次保持的自动应用，避免守护立即重开 |
| 恢复自动应用 | 新的用户切档、手动开启或重新开启偏好；后台恢复原目标不解除暂停 |
| 换档、停止 | 尝试撤销本模块覆盖 |
| 重启 | 偏好保留，但不自动启动保持、不自动切档；等用户主动执行后再应用 |
| 守护恢复 | 偏好开启且符合条件时核验并恢复丢失覆盖；不接管其他覆盖 |

日志位于 `/data/adb/modules/dpx/.runtime/`。正常清理失败会保留可重试记录并返回错误，不应把错误提示忽略后认作已停止。

```sh
# 指定档位并保持，24=8bit，30=10bit
sh /data/adb/modules/dpx/bin/dpxctl.sh apply 2560 1440 120 24

# 自动偏好
sh /data/adb/modules/dpx/bin/dpxctl.sh pace120 preference on
sh /data/adb/modules/dpx/bin/dpxctl.sh pace120 preference off

# 手动绕行与查询
sh /data/adb/modules/dpx/bin/dpxctl.sh pace120 on
sh /data/adb/modules/dpx/bin/dpxctl.sh pace120 off
sh /data/adb/modules/dpx/bin/dpxctl.sh pace120 status

# 自检与停止
sh /data/adb/modules/dpx/bin/dpxctl.sh selfcheck
sh /data/adb/modules/dpx/action.sh stop
```

## 当前发布状态与限制

**1.1 在 1.0 基础上将内屏 120Hz 调度绕行放开至外屏任意保持档位并默认开启，仍不代表已经完成所有实机稳定性验收。** 当前对外版本为 `1.1`，内部 `versionCode=110`，模块 ID 保持 `dpx`。外屏高于 120Hz 时内容节奏以内屏 120Hz 为准，且 60/100/144Hz 档位的绕行效果尚未实机验收。

- 基础 120/144Hz、24/30bpp 切换、绕行对照、一次跨锁屏解锁、自动恢复及真实长短拔插已在开发期间验证。
- 最新守护握手/独立清理修复通过本地故障回归与 Android 独立目录的真实锁交接测试；尚未以本次 1.0 完整安装重做显示切换、拔屏与真实 WebUI 全流程。
- 10bit 的 DRM bpp 读数不等于显示器端 RGB/4:4:4 确认。HDMI 像素时钟上限默认是估算配置，不是扩展坞自动识别结果。
- 不支持多物理外屏、自动跨固件偏移适配或未知 SoC。
- 自动偏好保存在模块目录；跨重启已覆盖设计与测试，跨模块安装升级的配置迁移仍需完善。
- 建议正常重启升级。旧开发版 owner 记录的无重启热迁移尚未实现。

模块会向 SurfaceFlinger 和厂商 composer 注入 Frida agent，属于底层显示实验。可能影响系统稳定性、功耗及对 Root/注入敏感的应用；没有验证所有反作弊或游戏环境，也不提供隐藏注入或绕过检测功能。先保留回退包，并在可恢复的测试环境使用。

## 思路来源与致谢

特别感谢用户指定的思路参考：

- **[Kimuinaii/OPlusAutoHR](https://github.com/Kimuinaii/OPlusAutoHR)** — [Releases](https://github.com/Kimuinaii/OPlusAutoHR/releases)。
- 酷安 **苦力小怕** 的 **[《米欧真加投屏高刷设置模块》](https://www.coolapk.com/feed/73477243)**。该帖列出的作者包括 Kimu、苦力小怕、念来过倒别你叫和 ChatGPT；具体署名以原项目、原帖为准。

这些资料对“区分物理输出刷新率、HWC/SF 模式和实际内容调度”“使用显示内部接口同步模式”“关注 HyperOS pacesetter 行为”的研究方向提供了启发。本仓库按本机 Android 17 / HyperOS 固件进行实现与收敛，**不是 OPlusAutoHR 官方版本，也不继承其通用兼容性承诺**。OPlusAutoHR 采用 Source Available 非商业许可，不能将其误标为 MIT 等宽松许可证；许可文本与链接见第三方声明。

还感谢：

- 用户提供的原始 DPX v2.0 包，原署名 **Eta**。本项目是在该包基础上审查、修订与实机验证，保留此来源说明。
- [Frida](https://frida.re/) 提供动态插桩工具；仓库附带的 `frida-inject` 继承自原始包，不是本项目自行实现的注入器。
- Perfetto / Trace Processor 用于开发期帧时间和 VSync 分析。

本仓库发布的是源码可查看的工程；未为来源不明或未核验的部分擅自授予新的统一宽松许可。第三方组件遵循各自条款，详情见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

## 构建与测试

```sh
bash tests.sh
bash test-auto.sh
bash test-lifecycle.sh
node --test test-agents.cjs
node test-web.cjs
python package.py
```

需要 Python 3、Node.js 和 Bash/常用 POSIX 工具；Android 专属行为通过 mock 测试，Linux 可运行真实 flock 分支。Windows Git Bash 会明确跳过依赖 Linux `/proc` 的并发分支。`package.py` 使用标准库生成 `dist/dpx_v1.1.zip` 并核验结构、权限、版本和注入器哈希。发布包不含开发期手机日志、转储或备份。
