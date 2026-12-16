# 来源、致谢与第三方组件

## 本项目的发布关系

模块显示作者为“月见里幽瞳、DeepSeekFlash、GPT-6.1-sol”。这项署名不取代已有第三方作品的权利声明。本项目以用户提供的 DPX v2.0 原始包为开发起点，原始包显示作者 Eta；保留来源，不将整个代码和二进制宣称为完全原创。

## 思路参考：OPlusAutoHR

- 项目：https://github.com/Kimuinaii/OPlusAutoHR
- 发布：https://github.com/Kimuinaii/OPlusAutoHR/releases
- 酷安原帖：https://www.coolapk.com/feed/73477243
- 许可：https://github.com/Kimuinaii/OPlusAutoHR/blob/main/LICENSE

原仓库当前许可为 **OPlusAutoHR Source Available License 1.0**，非商业、保留署名等条件详见随附 `licenses/OPlusAutoHR-LICENSE.txt`，不是 OSI 宽松开源许可。原仓库版权署名为 Kimu、酷安 @苦力小怕、酷安 @念来过倒别叫你（原帖用户名的文字次序有所不同，以原始页面为准）。

用户明确将以上两处作为本模块借鉴的思路。这些资料主要启发“区分物理输出刷新率、HWC/SF 模式与内容调度”的排查方向。本仓库采用本地固件验证的实现，没有导入 OPlusAutoHR 仓库源码，也不是其官方发行版。因原始 DPX 包的完整历史不可核验，不对其所有代码来源做“绝无借用”的保证。如果后续确认存在原项目代码的派生部分，应按原许可保留和遵守条款，而非用本仓库说明取代。

## Frida（仅历史版本）

1.0 / 1.1 及 RC 阶段曾随包分发 `frida-inject`，使用 Frida 17.22.2 宿主及自研 agent；当时的许可材料随历史标签保留。当前 2.0 源码与发布包已移除 Frida 二进制及两个 agent，没有 Frida 运行依赖。Frida 原项目与许可文本仍可在 https://github.com/frida/frida 查阅。

移除 Frida 可减少注入相关特征，但不保证规避所有 Root、调试、反作弊或其他软件检测。本项目不提供隐藏 Root 或反作弊绕过。

## 安装器与开发工具

模块包保留早期版本中的 Magisk 格式安装入口；没有在本次公开整理中建立其完整来源历史。KernelSU 用于已知设备的实机安装验收；Android / Qualcomm / Xiaomi 相关接口与商标归各自权利人，本项目不表示获得官方授权或背书。

独立 App 的源码使用 Android SDK 构建，不含 Gradle 或 android.jar 二进制；其签名密钥不在仓库内。Perfetto / Trace Processor 只用于开发期分析，不随模块发布。

## 本仓库没有再许可全部继承内容

“公开源码”不等于已为所有文件授予 MIT、Apache-2.0 或其他统一许可证。来源不完整的继承代码与旧二进制没有被本仓库擅自换许可证。查看、使用或再分发前，应确认适用组件及来源条款；若发现署名或许可遗漏，请通过仓库 issue 提供具体文件及来源证据，以便补充。
