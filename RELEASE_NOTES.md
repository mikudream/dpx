# 外接屏幕高刷解锁 1.1

基于 1.0 更新，将内屏 120Hz 调度绕行放开至外屏任意保持档位并默认开启。`version=1.1`，`versionCode=110`，ID=`dpx`。

## 主要变化

- **任意档位保持均启用内屏调度绕行**：外屏处于 60/100/120/144Hz 等任意 DPX 保持档位、且实际 DP 码流与目标一致时，自动指定内屏为 SurfaceFlinger 调度主屏（不再限于 120Hz）。
- **自动偏好默认开启**：未设置或非 `0` 时默认启用；保留手动撤销（暂停本次保持）和关闭偏好（写入 `0`，重启后保留）。从旧版升级安装后偏好按默认开启生效。
- **已知边界与限制**：外屏高于 120Hz 时内容调度节奏以内屏 120Hz 为准；60/100/144Hz 等非 120Hz 档位的绕行效果尚未完成实机验收。

**仅在 Redmi K90 Pro Max / myron / Android 17 / OS4.0.6.0.XPMCNXM 完成开发验证，不是通用Android高刷模块。** 这是实验性底层显示模块，使用Frida注入SF及厂商composer。当前1.1版本尚未在真机完成非120Hz档位及完整安装/WebUI/拔屏验收；已完成的实机、mock与打包校验范围请先阅读仓库说明。

安装：下载下方 `dpx_v1.1.zip`，通过Root模块管理器安装并正常重启。KernelSU已用于开发验证；其他管理器未完整验收。请勿无重启热替换旧开发版脚本。

SHA-256：

```text
85484c8f1b681df8b0f11137c3a33012c7ffff2ae08c878719b0c9f8026b7437  dpx_v1.1.zip
```

致谢：[OPlusAutoHR](https://github.com/Kimuinaii/OPlusAutoHR/releases) 与[苦力小怕的酷安帖](https://www.coolapk.com/feed/73477243)提供研究思路；本模块不是其官方版本。原始DPX包署名Eta，Frida等第三方条款见仓库THIRD_PARTY_NOTICES.md。
