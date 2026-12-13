# 原创低模蒙皮与表面量测

已交付独立 [ESM 入口](index.mjs)、[接口与复现](README.md)、[几何测试](test.mjs) 和离线审片脚本。每人 752 顶点、1428 面、18 组材质。运行时仅有 ./distance.mjs 和 ../contact.mjs 相对引用。仅本目录新增源码，未读现有模型，未改动共享求解器和主视口。此处所有测量针对程序原创低模最终蒙皮，不能外推到用户资产。

[绳端逐帧对照](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/cloth/v2/skin/line-comparison.mp4) · [拨帘反面逐帧对照](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/cloth/v2/skin/panel-comparison.mp4) · [双人全身](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/cloth/v2/skin/edited-line-front.mp4) · [反面](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/cloth/v2/skin/edited-line-back.mp4) · [运动机位](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/cloth/v2/skin/edited-line-move.mp4) · [可编辑副本](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/cloth/v2/skin/edited.json)

## 接入约定

- `import {skinActor,measureSkin} from './skin/index.mjs'`。传单个 `sample(...).actors[i]`，返回 `{vertices,triangles,materials}`，世界米、Y 向上，按三角形给材质。
- 材质名 `torso`、`neck`、`face`、`hair` 及带 `Left` / `Right` 前缀的 `Sleeve`、`Cuff`、`Palm`、`Fingers`、`Thumb`、`Leg`、`Boot`。Hand 定为掌心，腕和手指姿态推定。
- `measureSkin(mesh,item)` 接收完整 step 输出单项。返回 `{id,kind,minDistance,intersectingFaces,intersectingPairs,nearest,materials,pairs,minClearance,insideFaces}`，距离单位 m，`materials.RightPalm.minDistance` 等是分材质读数。相交面按蒙皮面去重，`pairs` 列 [蒙皮面号,布面号或绳段号]。布按可见零厚三角面，绳按各有限轴段的圆头管壁，完全进入该段内部另查 `minClearance`（距轴减半径）和 `insideFaces`（至少部分进入）。只测帧末，不能由锚点重合推断抓握。

- 可选 `glovePin(actor,'LeftHand',item.radius)` 和 RightHand，替换 pins 中 joint 并在每帧加入手套背侧虚拟关节，见 [review.mjs](review.mjs)。它改变系绳位置，未模拟手指抓放。手臂姿态、原始顶点、绳原长和求解参数保持一致。

## 帧末实测与复看

五段均为 F0–161、30 fps。披肩和帘幕按两件分别量，绳对两人分别量。下表按该段全部帧取最小值，单位 mm。A 和 B 对应输入的 a 和 b。

| 副本和物件 | A 间隙 | B 间隙 | 有交面的帧数 A / B | 双人量测均值 / P95 ms |
|---|---:|---:|---:|---:|
| 原版帘幕 | 3.086 | 224.085 | 0 / 0 | 12.42 / 19.97 |
| 扫手最远 X 从 0.240 改到 0.135 m | 10.240 | 212.093 | 0 / 0 | 10.55 / 15.98 |
| 两版披肩 | 25.611 | 995.489 | 0 / 0 | 含在上两行 |
| 原版绳，半间距 0.812 m | 0 | 0 | 162 / 162 | 4.84 / 7.41 |
| 手套背侧系点，半间距 0.812 m | 0.0847 | 0.0848 | 0 / 0 | 5.22 / 8.89 |
| 同一系点，半间距改到 0.765 m | 0.0630 | 0.0527 | 0 / 0 | 5.42 / 7.91 |

- [帘幕与披肩报告](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/cloth/v2/skin/original-panel-surface.json) 记录 F63 A 右袖面 964 到帘面 144 相距 3.086 mm。右袖口最近 10.144 mm F47、手套掌部 25.373 mm F54、露指 38.916 mm F57、拇指 53.319 mm F50。F58 物理代理报告手掌接触时，掌部仍隔 36.012 mm。F81 前臂帧末已离开，F161 最近部位换成鞋。披肩最近处是 F41 左裤腿面 741 与披肩面 97，躯干最近仍隔 42.499 mm。可见披肩悬离背部，保留了原输入的肩部锚点偏移。
- [原版绳报告](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/cloth/v2/skin/original-line-surface.json) 中，手套两端全程相交。露指均发生于 F45–47、F52–99，共 51 帧。F58 A 左手 22 面与第 0 段相交，B 右手 21 面与第 23 段相交，两边各含 12 个露指面。F100 露指分离，掌部仍相交。原样本没有松开绳端的动画。
- [外部系点报告](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/cloth/v2/skin/edited-line-surface.json) 中两端进入绳内的面也清零，A、B 露指最小间隙分别 12.141、12.144 mm。改半间距后仍无交面。绳原长均为 1.764687 m。F70 同走位改系点使端距从 1.624 m 降到 1.548 m，整绳应变从 2.334% 降到 0.176%。若导演需要保留原先的拉紧程度，需要另调绳长或走位。
- 初版 F49 掌根误混上臂，个别顶点离掌心约 0.20 m。已改用前臂与掌骨混合，回归测试逐帧核对掌部最远点小于 65 mm。最终读数均来自修正后的同一绑定。

## 证据与边界

输出目录为 C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/cloth/v2/skin/。程序从空工程生成原版，保存预览和可重开的测试副本。各段 *-track.json 保存输入和柔性顶点，*-surface.json 保存每帧两人全部材质及面号，*-summary.json 给出摘要和校验值。未代替主线进行交互式 UI 接入。

- [9 项测试通过](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/cloth/v2/skin/tests.txt)，含两段四手、鞋底、三角面积及 2475 对三角形的六边段面穷举对照。另用无 Node 全局对象的 VM 核查相对 ESM 依赖，重算 112 份报告与记录逐一一致，五条报告 SHA-256 一致，见 [核查记录](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/cloth/v2/skin/verify.json)。未在真实浏览器内跑主线。
- [20 段原速片记录](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/cloth/v2/skin/playback.json) 包括全身、反面、运镜和 A 手部近景。另有两段同机位并排片。FFmpeg 以 1 倍读速完整解码并记录逐帧 CRC，检查抽帧图与 F44–46、F57–59、F98–100 连续帧。另存 [原版半速](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/cloth/v2/skin/original-line-hand-half.mp4) 和 [改版半速](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/cloth/v2/skin/edited-line-hand-half.mp4)。CPU 软件深度缓冲，无 GPU 绘制事件，未进行 RenderDoc 抓帧。
- 本机 Ryzen 9 8945HX、Node 24.13 单路 CPU。计时仅含两人蒙皮和所有道具查询，不含物理求解、写盘或渲染。采用先缓存后回放，无法据此保证交互实时。按圆头段逐段量测时接头内部端帽也可能计入。本样本实际交面都在端段。无连续碰撞、双向反馈或真实演员抓握验证。
