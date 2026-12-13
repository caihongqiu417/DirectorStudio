# 场景线交接 · 2026-12-13

本线可直接导入。公共 core 尚未出现在本工作区，按任务给出的逐帧约定实施。已在本机读入相邻 grasp 和 rigid 接口做数据对接。路径、接口、复测步骤和许可见 [README.md](README.md)。

```js
import {loadScene, sampleScene, createSystem, rigidInputs} from './MapStudio/physics/scene/index.mjs'
const scene = await loadScene('Tools/Verification/PropRecast/青釉杯·双人交接.directorpack')
const frame = sampleScene(scene,24)
const system = createSystem({scene})
const input = rigidInputs(frame) // bodies 与 skipped 分列
```

- `scene.bodies` 按源编号索引，几何共用 `scene.meshes[body.geometry]`。本线的 `step` 返回 `bodies`、`events`、`channels.scene`。抓握线可调用 `sceneGrips(body, frame.channels.scene.interactions)`。有最终表演读数时为 `createSystem` 指定 `liveIds`，每帧喂相应位姿。否则道具采用工程摆放、道具动画或烘焙。
- 刚体线实测载入 dock 11 件、hall 2 件基础形体，新建世界各步进一帧。两张图各有 2 件地形或道路无基础形体，保留三角面查询并在 skipped 中说明。grasp 实读两件改版道具，均解析出 offer 和 receive。
- D 盘初始空闲 17,743,872 字节，仅此目录有新增小型源码和说明。未动共享代码、安装配置、服务和原工程。运行使用 CPU 和现有只读依赖。

## 证据

本轮目录为 [review-Y6vjJ1](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/scene/review-Y6vjJ1/)，汇总见 [results.json](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/scene/review-Y6vjJ1/results.json)。

| 工程 | 原工程可见实体 | 交换实体 / 片场实体 | 实例三角面 | 分段障碍 | 标记 | 支撑面中心 |
|---|---:|---:|---:|---:|---:|---:|
| dock-shift01/dressed.zaojing | 13 | 16 / 18 | 437415 | 27 | 2 | 19 |
| hall-walk-v2/restored.zaojing | 3 | 5 / 7 | 183770 | 18 | 2 | 0 |

造境原档与交换 world.json 逐字节摘要相符，逐物核对 TRS。两份片场包分离建筑地台后各多 2 个实体，实例总面数、逐障碍位置、尺寸、旋转和标记一致。dock 的 15 份不重复网格共 430297 面，按实例为上表的 437415 面。Unity 已存 Layout 的 16 个网格物件与 2 个标记全部绑定，物件位置最大偏差 0.001594 mm。用实际三角面重放同一段路径的地面射线，Unity 和 UE 各 69 个历史样本，最大高度差分别约 0.000106 mm 和 0.000053 mm。原始索引与命中面见 unity-profile.json 和 ue-profile.json。

| 交接工程 | 源三角面 | 第 24 帧沿用旧局部点偏差，给 / 接 | 实验握点移动 | 离线预览与原速片 |
|---|---:|---:|---:|---|
| 罗盘 | 2598 | <0.001 / <0.001 mm | 7.923 mm | [可编辑](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/scene/review-Y6vjJ1/take1.html) · [24 fps](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/scene/review-Y6vjJ1/take1.mp4) |
| 青釉杯 | 1696 | 10.96 / 19.41 mm | 7.868 mm | [可编辑](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/scene/review-Y6vjJ1/take2.html) · [24 fps](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/scene/review-Y6vjJ1/take2.mp4) |

两份道具用存档实测位姿各回放 52 帧。命名握点到可见三角面全段最大距离 <0.001 mm。实验只把给出手接点沿局部 Y 提高 8 mm 后投回最近三角面，未改姿态，未重算手指。第 24 帧原版四手的已有蒙皮检查分别列在结果的 archivedSkin 中，青釉杯给、接手的间隙上界为 0.554、1.036 mm，该帧各自相交面数均为 0。此读数只适用于原版该帧。两段原版与撤销 NDJSON 的 SHA-256 逐对一致。

- 七组单元测试、场景回归、确认下载再读、撤销和手动偏移均通过。CPU 预览增加固定的 XY 轨迹后复录，ffprobe 逐片确认为 H.264、52 帧、24 fps。离线 Chrome 在正反两向各播放一遍，四次都观察到 52 个帧号，见 playback.json。跟随机位只审道具和锚点。未启动引擎、未重渲染全身、未用 GPU 或 RenderDoc。
- 片场 PropPhysics.director 另测 240 帧 5 条烘焙命中，见 bake.ndjson。内置程序道具用独立目录数据提供近似盒球，无实际三角网格时不会冒充表面。UE Python 采集器做过模拟对象检查和 Node 变换测试，未在运行中的 UE 编辑器执行。
