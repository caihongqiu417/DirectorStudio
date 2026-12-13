# 推箱与交接复核包

本机审片页为 `~/Documents/ZaojingReview/CinePhysics-1213/core/project/kit-iH8aqe/review/index.html`。同目录上一级的 `review.zip` 可复制到其他本地目录，完整解压后直接打开。工作台、视频和工程不提交到源码库。

1. 先放“鞋底推箱”。到第 26 帧切反面观察左靴和裤脚。切“换演员复测”，第 62 帧复核收势。上排固定全身骨架，下排跟拍真实蒙皮和木箱。红色表示相交的三角面。
2. 在“接杯帧间避让”看第 19 帧和第 28 帧附近。两版整帧都无相交，帧间按实采顶点直线移动检查。第 36 帧起手指仍可能突然张开。最后两组为早段和收手的历史单项对照。
3. 点“打开七镜头工作台”。第 2 个镜头选择“帧间避让”。第 6、7 个镜头选择“按鞋服碰撞”。可以挪开再拍。另存前需要确认，撤销也可先看预览。页面底部提供九份可重开的导演作品。
4. 骨架视图、播放器蒙皮和物理子步的证据不同。工作台只在版本匹配时显示已采的最终表面记录。新摆位需重新采样。局限见[鞋服驱动](../motionfit/README.md)、[推箱审片](../footfilm/README.md)与[接杯检查](../INTERVALS.md)。

## 复拍

在 `MapStudio/physics` 执行。使用 `build.mjs --surfaces` 对应的本机已测目录，重测后按本次运行编号更新输入。未指定该选项时仍支持前一版组包。

```powershell
$core = Join-Path $HOME 'Documents/ZaojingReview/CinePhysics-1213/core'
node core/project/kit/build.mjs $core --surfaces
node core/project/kit/check.mjs "$core/project/kit-iH8aqe"
```

已在新目录解压核对 SHA-256 清单，离线播放 23 段原速录像，共 1564 帧，浏览器丢帧 0。九份作品均在解压后的工作台重开。验证包含切换机位、标记跳转、前后帧、半速与窄屏布局。见 `test-iUirKj/report.json` 和 `test-iUirKj/preview.png`。
