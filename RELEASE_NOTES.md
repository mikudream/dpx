# 外接屏幕高刷解锁 1.0

首次公开发布，基于本地RC8代码重新编号。version=1.0，versionCode=100，ID=dpx。

支持链路/EDID档位选择、8/10bit、严格切换校验、目标保持、120Hz调度绕行及自动偏好。默认不开机切档，自动偏好默认关闭。开启后只有主动进入实际120Hz保持才应用。

**仅在 Redmi K90 Pro Max / myron / Android 17 / OS4.0.6.0.XPMCNXM 完成开发验证，不是通用Android高刷模块。** 这是实验性底层显示模块，使用Frida注入SF及厂商composer。首次公开版本尚未重做完整安装/显示切换/WebUI/拔屏验收；已完成的实机、mock与锁测试范围请先阅读仓库说明。

主要修复：守护启动确认和锁交接、停止独立清理、网页回调超时旧状态。保留对未知固件的拒绝与覆盖所有权防护。

安装：下载下方dpx_v1.0.zip，通过Root模块管理器安装并正常重启。KernelSU已用于开发验证；其他管理器未完整验收。请勿无重启热替换旧开发版脚本。

SHA-256：

```text
e0e8a6999b4a28e17a7dc21a052bcc9089c7f106363d40505529f0e4e967eb44  dpx_v1.0.zip
```

致谢：[OPlusAutoHR](https://github.com/Kimuinaii/OPlusAutoHR/releases) 与[苦力小怕的酷安帖](https://www.coolapk.com/feed/73477243)提供研究思路；本模块不是其官方版本。原始DPX包署名Eta，Frida等第三方条款见仓库THIRD_PARTY_NOTICES.md。
