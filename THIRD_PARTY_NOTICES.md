# 来源、致谢与第三方组件

## 本项目的发布关系

模块显示作者为“月见里幽瞳、DeepSeekFlash、GPT-6.1-sol”。这项署名不取代已有第三方作品的权利声明。本项目以用户提供的 DPX v2.0 包为开发起点，原始包显示作者 Eta；保留来源，不将整个代码和二进制宣称为完全原创。

## 思路参考：OPlusAutoHR

- 项目：https://github.com/Kimuinaii/OPlusAutoHR
- 发布：https://github.com/Kimuinaii/OPlusAutoHR/releases
- 酷安原帖：https://www.coolapk.com/feed/73477243
- 许可：https://github.com/Kimuinaii/OPlusAutoHR/blob/main/LICENSE

原仓库当前许可为 **OPlusAutoHR Source Available License 1.0**，非商业、保留署名等条件详见随附 `licenses/OPlusAutoHR-LICENSE.txt`，不是 OSI 宽松开源许可。原仓库版权署名为 Kimu、酷安 @苦力小怕、酷安 @念来过倒别叫你（原帖用户名的文字次序有所不同，以原始页面为准）。

用户明确将以上两处作为本模块借鉴的思路。本次整理没有导入 OPlusAutoHR 仓库源码，也没有将两个项目视为同一官方项目；因原始 DPX 包的完整历史不可核验，不对其所有代码来源做“绝无借用”的保证。如果后续确认存在原项目代码的派生部分，应按原许可保留和遵守条款，而非用本仓库说明取代。

## Frida

- 项目：https://github.com/frida/frida
- 核心库：https://github.com/frida/frida-core
- 文档：https://frida.re/

`src/bin/frida-inject` 为从用户原始模块中保留的 Android 二进制，开发说明称 Frida 17.22.2；未取得该二进制完整构建记录，因此不将版本及可复现构建状态宣称为独立核验结论。固定 SHA-256：

```text
eb50c727a6b8e1c61d48e68167a3ef493341383c09655a573663eebee851d6d3
```

Frida / frida-core 当前上游 COPYING 为 wxWindows Library Licence 3.1，附带库许可与二进制分发例外。随附 `licenses/FRIDA-COPYING` 和引用 LGPL 文本 `licenses/FRIDA-COPYING.LIB` 供查阅；具体组件及依赖仍适用各自许可，上游完整源代码及构建说明见上方项目。该工具不是 DPX 自研组件。

## 安装器与开发工具

模块包保留原始包中的 Magisk 格式安装入口；没有在本次公开整理中建立其完整来源历史。KernelSU 用于实机安装验收，Android / Qualcomm / Xiaomi 相关接口与商标归各自权利人，本项目不表示获得官方授权或背书。

Perfetto / Trace Processor 用于开发期分析，不随模块发布。

## 本仓库没有统一再许可声明

“公开源码”不等于已为所有文件授予 MIT、Apache-2.0 或其他统一许可证。来源不完整的继承代码与二进制没有被本仓库擅自换许可证。查看、使用或再分发前，应确认适用组件及来源条款；若发现署名或许可遗漏，请通过仓库 issue 提供具体文件及来源证据，以便补充。
