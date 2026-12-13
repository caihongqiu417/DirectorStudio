# 原创低模蒙皮与表面量测

已可直接导入 index.mjs。每人 752 顶点、1428 面、18 组材质。8 项测试通过，含两段所有 F0–161 的四手、脚底和三角面积检查，及 2475 个三角对的独立穷举对照。初版 F49 掌根权重误混上臂，已改成前臂与掌骨，补测掌垫最远点不超过掌心 65 mm。全段读数、回放进行中。量测为离线审查，建议缓存帧和读数后再播放。运行时仅有 ./distance.mjs 和 ../contact.mjs 相对引用。仅本目录新增文件，未使用已有模型。输出目录 C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/cloth/v2/skin/。

接入约定（浏览器 ESM，相对引用）：

- `import {skinActor,measureSkin} from './skin/index.mjs'`。传单个 `sample(...).actors[i]`，返回 `{vertices,triangles,materials}`，世界米、Y 向上，按三角形给材质。
- 材质名 `torso`、`neck`、`face`、`hair` 及带 `Left` / `Right` 前缀的 `Sleeve`、`Cuff`、`Palm`、`Fingers`、`Thumb`、`Leg`、`Boot`。Hand 定为掌心，腕和手指姿态推定。
- `measureSkin(mesh,item)` 接收完整 step 输出单项。返回 `{id,kind,minDistance,intersectingFaces,intersectingPairs,nearest,materials,pairs,minClearance,insideFaces}`，距离单位 m，`materials.RightPalm.minDistance` 等是分材质读数。相交面按蒙皮面去重，`pairs` 列 [蒙皮面号,布面号或绳段号]。布按可见零厚三角面，绳按各有限轴段的圆头管壁，完全进入该段内部另查 `minClearance`（距轴减半径）和 `insideFaces`（至少部分进入）。只测帧末，不能由锚点重合推断抓握。

已跑完 5 段，每段 F0–161，30 fps。原版帘幕与 A 最小距离 3.086 mm，披肩 25.611 mm，双人均无交面。原版绳两端穿过手套 162 帧，两侧露指各 51 帧。提供 `glovePin(actor,'LeftHand',item.radius)` 和 RightHand 可选手套背侧系点，保持手势、绳原长、求解参数，替换 pins 中 joint 并在每帧加入对应虚拟关节（示例 review.mjs）。重算后两端最小间隙 0.0847 mm，交面、进入绳内的面均清零，改半间距 0.765 m 亦无交面。代价是 F70 端距从 1.624 m 降到 1.548 m，整绳应变从 2.334% 降到 0.176%。这是手套系绳，未模拟手指抓放。主线可选接入。证据在输出目录 original / edited / alternate 的 *-track、*-summary、*-surface.json。
