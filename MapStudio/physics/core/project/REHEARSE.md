# 七镜头工作台

本页保留第一轮手腕修正的证据。下一轮[收手修正与审片包](DELIVERY.md)已复核第 29 帧两手相交并提供可撤销选项。

本机从 `~/Documents/ZaojingReview/CinePhysics-1213/core/studio/director07.html` 进入，不需要联网。选择动作，计算预览，按作品帧率看完正反面。点击时间线里的“需复核”可以定位到对应帧。确认后另存导演作品或试拍记录。撤销也有预览，回到第一版导出的导演作品与原包逐字节相同。

- 两段交接选“持物避让 · 退手 11 帧 · 缓出”。左边始终是打开时的作品。要单看手腕修正的影响，用下表中同一条接空动作的蒙皮对照。另有单人持杯、动捕落座和两段[推箱排练](contact/README.md)。
- 浅滩选“走位 · 试走另一条路线”。可手改 X、Z 和转身，脚下高度按原地形重算。确认后的偏移以新位置为基准，候选入口随之收起。回到未改动的版本可再次选择。坡地结果另存为可编辑镜头，未写回地图。
- [接线](README.md)沿用原作品与采样分离、确认后导出副本的做法。不同资产的采样库互不替代。工作台显示骨点、代理和道具，不提供正式成片渲染。

## 复核结果

证据相对上述 `core/` 输出目录，作品、引擎、视频和缓存都在本机。包内只写必要的姿势、运动和交接控制。附件内容逐一核验。

| 复拍 | 证据 | 结果 |
| --- | --- | --- |
| 交接前腕部避让 | `project/early/audit-f1euzx4m` 和 `project/early/film-efbmyn15/{front,back,slow}.mp4` | 只比较换位接空的两个版本。罗盘第 3 至 8 帧、杯第 6、7、20 帧的手与道具相交面配对累计从 175 和 40 降到零。第 24 帧交接起保持原试拍的四手和道具，松手、落地未变。杯第 29 帧两手间的 143 对相交仍在。相交面计数不能换算成穿透深度。 |
| 工作台复核 | `project/review07/result.json` 和 `project/native07/result.json` | 新姿势和既有松手方案都能导出、撤销、重新打开。避让副本与独立 Player 打开的候选字节相同。采样只覆盖已检查版本的作品帧，不保证帧间、衣袖和躯干。 |
| 坡地换位 | [测量方法](../grade/recheck/README.md)，`grade/recheck/check-ZVNWyX/review-9NLaaa/walk.mp4` | 相对源工程 X 增 8、Z 增 69 厘米。与 Z 增 75 厘米对照，第 25 帧左脚避开，碰箱由 28 帧变为 34 帧，箱子水平末移约 516 毫米。第 14 帧右脚尖球仍进入 20.65 毫米。时间线会提示动画脚球与动态盒体重叠超过 1 毫米的帧。地面用倾斜盒近似，旧道路有一个缺少代理的对象。 |
| 推箱 | `project/contact/review07/result.json` | 两名演员实际接触分别为 9 帧、3 帧。移开 85 厘米后均为零。球体跟随原动画，未调整演员姿势。 |
| 原速播放 | `project/play07`、`project/early-play07`、`project/grade-play07`、`project/desk/contact` 下的 `report.json` | 浏览器 1 倍播放 14 段，共观测 1,026 个编码帧，丢帧 0。含一段预先慢放的局部复核。离线解码不代表实时解算速度。 |

## 复现顺序

在 `MapStudio/physics` 执行。输入目录由本机采集流程产生，下面的字母代表各步骤的输出目录。新页面和验收目录使用未占用的路径。

1. 按[五镜头接线](README.md)取得原始镜头目录 S、三份正式副本目录 C 和单人持杯等采样。按[推箱接线](contact/README.md)取得两段承重原镜头目录 B。另保留动捕落座的 `bench.original.take.json`。
2. 用 [early](early/) 的离线试拍生成避让方案 P 和四手表面检查 A，另用 `python -B core/project/contact/sample.py P/early0.directorpack P/early1.directorpack` 得到全身回读 R。运行[走位复查](../grade/recheck/README.md)取得 W。
3. `node core/project/rehearse.mjs S P A R W` 生成 H。校验源包及新包散列、每帧手腕、整条走位、复查提示、重开和撤销。示例 H 为 `project/rehearse-2f1zGq`。
4. `node core/studio/build.mjs H/0.original.take.json 新页面.html H/1.original.take.json S/2.original.take.json H/dock.original.take.json bench.original.take.json B/0.original.take.json B/1.original.take.json`。额外构建工具安装在页面输出目录。
5. 分别执行 `node core/studio/check-ensemble.mjs 新页面.html H 目录一 --rehearse --video`、`node core/studio/check-ensemble.mjs 新页面.html C 目录二 --native`、`node core/studio/check-ensemble.mjs 新页面.html B 目录三 --contact`。用 `node core/project/desk/play.mjs 视频目录 新记录目录` 检查播放到结尾、丢帧和每帧回调。
