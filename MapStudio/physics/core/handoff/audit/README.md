# 六条剧情物理线复核

从仓库根目录运行 `node MapStudio/physics/core/handoff/audit/check.mjs`。Node 24.13 和 FFprobe 实测六个公开子入口均可导入，`createSystem` 与 [SDK 根入口](D:/Cdev/DirectorStudio/MapStudio/physics/index.mjs) 对应工厂一致。已逐段解码 1666 帧、解析六份专项工程。点击各段片名可打开原速视频。

| 公开入口 | 对照原速片 | 帧数 / 每秒帧数 | 配套文件 | 观察范围 |
|---|---|---|---|---|
| [scene](D:/Cdev/DirectorStudio/MapStudio/physics/scene/index.mjs) | [周转箱落水](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/map-example/release-KXGC7T/compare.mp4) | 192 / 24 | [工程](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/map-example/release-KXGC7T/original.shot.json) · [脚本](D:/Cdev/DirectorStudio/MapStudio/physics/core/map-example/run.mjs) | 手是球形代理，水域和底部碰撞只覆盖局部。 |
| [actors](D:/Cdev/DirectorStudio/MapStudio/physics/actors/index.mjs) | [高凳与低凳](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/actors/final/review.mp4) | 524 / 30 | [工程](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/actors/final/high.take.json) · [脚本](D:/Cdev/DirectorStudio/MapStudio/physics/actors/review.mjs) | 用骨架和支撑盒复核，需要同目录上一级的 ASF 和 AMC 动捕文件。 |
| [grasp](D:/Cdev/DirectorStudio/MapStudio/physics/grasp/index.mjs) | [两人递物](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/grasp/review-24fps.mp4) | 104 / 24 | [工程](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/grasp/edited.grasp.json) · [脚本](D:/Cdev/DirectorStudio/MapStudio/physics/grasp/replay.mjs) | 原片叠加识别结果，手部姿势沿用存档，仍有表面相交。 |
| [rigid](D:/Cdev/DirectorStudio/MapStudio/physics/rigid/index.mjs) | [连锁碰撞与柜门](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/rigid/upstream/review/compare.mp4) | 396 / 24 | [工程](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/rigid/upstream/review/counter.project.json) · [脚本](D:/Cdev/DirectorStudio/MapStudio/physics/rigid/demo.mjs) | 所选工程是第一段。手和前臂用代理，未测衣袖。 |
| [cloth](D:/Cdev/DirectorStudio/MapStudio/physics/cloth/index.mjs) | [两人牵绳](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/cloth/v2/skin/line-comparison.mp4) | 162 / 30 | [工程](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/cloth/v2/skin/edited.json) · [脚本](D:/Cdev/DirectorStudio/MapStudio/physics/cloth/skin/review.mjs) | 这是系绳约束，拉紧程度会变，没有手指抓放动作。 |
| [environment](D:/Cdev/DirectorStudio/MapStudio/physics/environment/index.mjs) | [涉水与草地](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/environment/compare-24fps.mp4) | 288 / 24 | [工程](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/environment/original.json) · [脚本](D:/Cdev/DirectorStudio/MapStudio/physics/environment/workshop.mjs) | 编排走位与代理骨架，水面和压痕采用高度场。 |

[六项联测](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/audit/tests.tap) 全部通过。覆盖外部地图与 NPC、落水回拖、六系统同帧及替换后端、编辑与撤销确认、自动握持到刚体的命令和约束两种路径。六条影片来自各自的样本，联测没有把它们拼成一次完整演出。专项工程需按对应脚本载入。此次未重新渲染影片或复测引擎实时帧率。

[审片清单](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/audit/manifest.json) 的 `items` 按时间线顺序排列。`video`、`project`、`entry`、`source` 分别是影片、工程、公开入口和示例脚本的本机绝对路径。
