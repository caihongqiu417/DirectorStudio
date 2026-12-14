# 落地、交接和贴坡试拍

打开本机 `~/Documents/ZaojingReview/CinePhysics-1213/core/project/kit-K0QNCl/review/index.html`。移动时带走同级 `review.zip` 并完整解压。镜头均为 24 帧每秒，帧号从 0 开始。先原速看完整段，再用标记、半速、方向键与背面机位检查。第 03 组在同一画面显示两个方向。右侧可滚动查看全部 20 组。

| 从哪里开始 | 能做什么 | 余下问题 |
| --- | --- | --- |
| 02 道具落地 | 页面下方“导演播放器专用”两份作品直接用导演片场打开。F36 松手，F48 冲量由实测外形确定。 | 原版单盒在表面仍离地 21.82 和 8.14 毫米时已受力。凸包在首次冲量步末的距离约 0.1 和 0 毫米，之后最深仍有 1.034 和 0.260 毫米穿地。 |
| 03 交接时的肘和腕 | 左右对照给方 F23–24 的关节。保留交接位置，重新安排肘部，经独立播放器复采 F20–27。 | 罗盘第 24 帧腕弯仍为 85.59°。袖子和躯干未测。 |
| 05 松开手指、06 接杯帧间避让 | 第 05 组让手指在 0.25 秒内松开。第 06 组单独核对接收手与杯子及另一只手。 | 手指和肘部是独立的宿主接入试验。正式播放器只读作品中的动作，不自动读取这两种附加轨道。 |
| 07 至 12 贴坡 | 工作台第 4 镜头选择“贴坡 · 用脚掌推物”。走位 X、Z 输入 0、75 厘米，预览再确认。随后选“贴坡 · 减少小腿穿插”。 | 走位不变，腿脚入箱从 22 帧降至 15 帧。小腿峰值由 51.52 降至 23.30 毫米，箱子多触水一帧。另一路线效果很小，箱子还多移动 4.7 厘米。 |

也可在工作台直接打开 `takes/route-1.take.json`，从第二步继续。先查看第 36、37 帧，再回放整段。确认后另存试拍记录，撤销也需预览和确认。对照 `takes/leg-1.take.json` 可核对结果。坡地小腿按动画骨点估算，和第 01、04 组实测鞋靴蒙皮分开判断。工作台 9 个导演作品及 6 个走位文件经过导入检查，两个 `player/` 落地作品另走原生文件核验。不要用附加轨道套到落地作品或其他版本。

## 怎么接入

- [道具松手后按外形落地](landing/README.md) 使用可替换的刚体后端。只适用于一个自由道具和一块水平地面，宿主确认后再导出轨道。当前工作台的默认重算仍按盒体。
- [肘部修正](wrist/README.md) 放在手部定位完成之后。[松指](gripcheck/README.md) 需要本地指骨通道。都按作品摘要校验。两者分别测过，没有把组合效果算进结果。
- [脚掌推物](../grade/drive/README.md) 之后可选[小腿恢复速度和力矩分配](../grade/feedback/README.md)。只对同一演员的配对脚掌和小腿有效。

## 复查同一批资料

实际演员、场景和引擎采样只在本机保存。工作目录为 `MapStudio/physics`。先用 `node --test core/project/landing.test.mjs core/project/wrist/elbow.test.mjs core/grade/feedback/feedback.test.mjs core/grade/drive-ui.test.mjs` 测纯数据和界面规则。无演员资料时跳过两条实采腕部检查。

下面的命令复用先前的真实采样。目录中的 `report.json` 保存了结果。查不同工程时需重新从播放器采样，不能沿用此次报告。所有输出均用新目录。

```powershell
$root = Join-Path $HOME 'Documents/ZaojingReview/CinePhysics-1213/core'
$p = Join-Path $root 'project'
$env:TMP = $env:TEMP = "$root/tmp"
$env:MAP_DIST = "$root/dist"
node core/project/verify-landing.mjs "$p/intervals-DWUOFM" "$p/landing/trial-yMRLLp" "$p/contact/sample-jdugz35_" "$p/gripcheck/read-aieedetd" "$p/gripcheck/surface-gocmwvpa"
$dest = "$root/grade/feedback/check-" + [guid]::NewGuid().ToString('N')
node core/studio/check-ensemble.mjs "$root/studio/director12.html" "$root/grade/feedback/run-upQHP6" $dest --sole "--calf=$root/grade/drive/run-0n3I0n"
$kit = node core/project/kit/build.mjs "$root" --revisions
node core/project/kit/check.mjs $kit[0]
```

[落地副本检查](verify-landing.mjs) 从原来的交接落空方案开始，先预览再确认，导出结果逐包比对播放器输入摘要。结果在 `landing/player-IRtCEI/report.json`。对两件作品分别核对 52 帧，全部演员及松手前的道具与旧版相同。松手后位置与播放器读数一致，角度误差小于 0.000008 度。倒序定位与正序一致，撤销后副本逐字节恢复。手和道具的 51 个区间按相邻帧对应顶点直线移动，未发现相交或未决区间，不能代替引擎对中间时刻重新求姿。

工作台复测记录在 `grade/feedback/check-12`，实播在 `grade/feedback/play-12`。三条路线各正反两面，每段 124 帧。计算时长为本次机器上的约 1.7 至 1.9 秒，随后读取缓存播放。原速录像帧率不代表物理实时求解能力。
