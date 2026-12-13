# self 接线

已完成接口、样本、独立测试及主求解器联测。主线可调用 `createSystem(config,{createContacts})`。在每轮所有物体完成结构投影后调用 `project(items,h)`，帧末调用 `measure(items)`。返回 `{penetration,worst,touching,locked,self,inter,candidates}`，penetration 单位 m，touching 为距目标厚度 0.1 mm 内的面或段对数，self、inter 分别统计同物体和异物体。无跨帧状态。接口和复现见 [README.md](README.md)。

样本入口 `demo.mjs` 的 `demo()` 返回 `{config,frames}`，30 fps 78 帧，保留 `config.colliders=[]`。左侧 drape 落向 rail，右侧 loop 同绳松弧落向横绳。仅翻转 config.selfCollision 为 false 可对照。主线已提供默认导入，另用 `createSystem(config)` 重算开关各 78 帧，与显式注入的顶点及启用时的接触读数一致。本线没有改动父目录文件。

## 实测

[汇总](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/cloth/v2/self/summary.json) · [测试日志](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/cloth/v2/self/tests.txt) · [样本与双轨迹](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/cloth/v2/self/demo.json) · [镜像](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/cloth/v2/self/mirror.json) · [同布折叠](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/cloth/v2/self/fold.json) · [双层布](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/cloth/v2/self/layers.json)

11 项独立测试通过，含初始穿面后法向翻转的回归。4 种输入分别启用与关闭碰撞，共 456 个作品帧。每次从中点的 JSON 快照恢复到新实例，后半段合计 228 个作品帧的顶点和读数逐项相同。所有锁点误差为零。关闭时以相同测量器独立复测。

| 输入 | 开启时峰值 mm | 关闭时峰值 mm | 开启时帧末接触 |
|---|---:|---:|---|
| 原样本自碰撞 | 0.001833 F19 | 37.8132 F19 | F19–77 |
| 原样本层间 | 0.002066 F53 | 40 F9 | F9–77 |
| 镜像自碰撞 | 0.006458 F52 | 37.8132 F19 | F19–77 |
| 镜像层间 | 0.041958 F55 | 40 F9 | F9–77 |
| 同布折叠 | <0.000001 | 40 F7 | F6–35 |
| 双层布 | 0 | 40 F7 | F6–35 |

F19 为 loop 段 2 与段 11，F53 为 drape 面 16 与 rail 段 1。另单测 drape 的同布接触，F24 面 0 和 48 残余 0.0000295 mm。F77 布片顶点 17 开关高度分别为 1.179 和 0.014 m，绳弧顶点 12 为 1.160 和 0.692 m。两组布料专项的活动端 F35 开启时约 0.940 m，关闭时分别为 0.254 和 0.256 m。

Node 24.13.0，Windows x64，单路 CPU。原样本主求解器每帧均值 30.41 ms，P95 54.73 ms，含帧末测量，不含脚本复测和渲染。机器负载影响明显。30 fps 为作品时间基。镜像会改变宽相遍历与投影次序，数值并非逐点镜像。狭相为离散最近点和有限的越侧修正，极快擦过、深穿和不相容的锁点仍可能留有残余。本线仅交付物理轨迹与实测，渲染由主线负责。
