# 接戏、推箱与贴坡的完整试拍

本机打开 `~/Documents/ZaojingReview/CinePhysics-1213/core/project/kit-vbq8Zl/review/index.html`。同级上层的 `review.zip` 可完整解压到另一个本地目录。页面能在断网环境使用，不包含播放器安装程序。

## 建议先看

- 第 1、2 组是两段实测鞋服推箱。切到反面看第 26 和第 62 帧。用[工作台的鞋服选项](../motionfit/README.md)另摆道具。
- 第 3 组是松手。第 36 帧和第 88 帧对应两件作品首次自由运动的时刻。两边都在播放器读回最终指面。右侧播放器加载了[指骨缓出 SDK](../gripcheck/README.md)生成的轨道。这个版本从第 36 帧开始逐渐松开，首帧指面最大位移从 77.08 降至 5.88 毫米。正式播放器还没有这条通道，仅打开导演作品时仍然是左列动作。两份轨道以原包 SHA-256 绑定，每个手臂和每次松手单独处理。现有方案不处理第 24 帧的折腕。
- 第 4 组是[帧间避让](../INTERVALS.md)。第 19 和 28 帧的标记代表到下一帧的区间。按整帧顶点插值估算，实际播放器可能采用不同的插值方式。
- 第 5 至 7 组在相同走位下比较原版和[按脚掌推物](../../grade/drive/README.md)。第 7 组的门在第 13 至 15 帧被推动，第 25 至 45 帧碰布，全程涉水。前两组碰箱路线绕开了门和布。箱子按新碰撞形状和子步率重算，位移会改变。

## 编辑与撤销

工作台第 4 个镜头选“贴坡 · 用脚掌推物”。零偏移直接看原路。X 加 8、Z 加 69 厘米或只给 Z 加 75 厘米试另外两条路线。先计算预览，确认后另存试拍记录。撤销同样先预览，再确认。第一条改线的腿脚入盒帧数由 35 降至 11，第二条从 33 降至 22，第二条第 37 帧仍有 51.52 毫米小腿入盒估算值。腿脚范围按动画骨点和半径计算，不能当成蒙皮穿透深度。门、布和水是 SDK 的场景求解。原镜头另有一个没有可画形状的场景节点，工作台标明并跳过。

页面下方九个导演作品、三个工作台走位记录都能在七镜头工作台重开。两份指骨 JSON 单列给宿主接口使用，不通过工作台的工程打开按钮导入。原始文件均保留。

## 复现

从 `MapStudio/physics` 执行。输入沿用[鞋服与交接验证](SURFACES.md)。本轮七镜头页面为 `studio/director11.html`。以新输出路径替换示例中的目录。脚掌验证的第一遍在工作台同时输入走位和形状调整。第二遍在相同走位下仅重算脚掌、腿和刚体，每条路线各保留正反两段录像。

```powershell
$core = Join-Path $HOME 'Documents/ZaojingReview/CinePhysics-1213/core'
$d = "$core/grade/drive"
$html = "$core/studio/director11.html"
node core/studio/check-ensemble.mjs $html "$d/run-0n3I0n" "$d/check-11" --sole
node core/studio/check-ensemble.mjs $html "$d/run-0n3I0n" "$d/check-11-film" --sole --video
node core/project/desk/play.mjs "$d/check-11-film" "$d/play-11"
node core/project/kit/build.mjs $core --performance
node core/project/kit/check.mjs "$core/project/kit-vbq8Zl"
```

组包还要有本轮 `project/review11`、`project/contact/review11` 和 `project/native11` 三项工作台验收结果。固定的本机目录和看片标记只在实测与组包脚本中使用。解压后验证了全部文件摘要、前后帧、机位、半速、窄屏、重开、轨道与原包对应。31 段共 2516 帧，离线原速播放丢帧 0，见 `test-D8wzWx/report.json`。
