# 离线挂布试拍台

双击本地 ZaojingReview/CinePhysics-1213/core/project/drapedesk/editor-Wy131L/index.html。选走位，全身原速看完，再定位首次触碰、最近处、最大变化。换到近景或背面保留当前作品帧。中栏只供诊断，右栏为允许确认的方案。影片使用真实排练表面重新绘制。播放器复测与影片分别计算，末位可能受浮点与导出精度影响。

确认前不能下载。确认只影响该页这一条走位。可分别另存可继续修改的 take.json 和实际播放器重开的 directorpack。撤销和重做也有确认，原文件保持原样。已存文件核对仅逐字节比较当前版本，不能导入陌生工程。关页后重新打开回到原版。

[接线与提案](../../grade/drape/README.md) · [三栏影片](../../grade/drapeview/README.md) · [独立播放器](../drapehost/README.md)

从 MapStudio/physics 运行，$root 指向上面的 core 私有证据根。构建需要工作区已有的 esbuild，浏览器验收使用已有的 playwright-core 和 Chrome 或 Edge。页面可离线使用，无运行时服务。

```powershell
node core/project/drapedesk/build.mjs "$root"
node core/project/drapedesk/check.mjs "$root" editor-Wy131L
node core/project/drapedesk/verify.mjs "$root"
```

重建后第二行换成新目录。第三行只读复核本地封存结果。页内包含私人作品和视频，禁止上传。构建入口固定核验本次审片的影片、校准、报告及播放器原件摘要，替换镜头应重新测量、审片并绑定相应证据。页面启动后再次核验内容和提案，损坏即关闭另存。摘要仅防混片和误改。

离线浏览器结果在 project/drapedesk/check-po9CDI/report.json。六条各 124 帧，以每秒 24 帧播放到结束，共 744 帧，视频质量接口报告丢帧 0。两条各自取消后都无下载。确认、撤销、重做，分别导出两种格式，共 12 次下载，逐字节匹配，错误版本核对失败。篡改内容后阻止下载。页面没有网络请求或脚本错误。本轮可选的是两条已测走位，调节新距离或更换表演需调用 SDK 重新求解。
