# 导演交接镜头

正式工程可直接打开 [罗盘](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/director-clip/release-6QMOZX/0.take.json) 和 [青釉杯](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/director-clip/release-6QMOZX/1.take.json)。两份均为 `cine/take@1`，24 fps，各 52 帧。手部和道具逐帧采样、局部网格与交接目标都在文件内。父目录下同名文件是开发期初稿，杯的早期版本在接近途中切换目标，曾误报一次抓空。请使用上述正式版。

## 读回与复测

从仓库根运行，已有 SDK 依赖即可。[最小示例](open.mjs) 只经公共入口 `createTake(JSON.parse(...))` 打开。生成与复核脚本从两份 `Tools/Verification/PropRecast/*.directorpack` 及 `grasp/baseline.json` 实采记录读取输入。每次写入新目录，原包只读。

```powershell
$dir = "$HOME/Documents/ZaojingReview/CinePhysics-1213/core/director-clip"
$env:TEMP = $env:TMP = $env:MAP_DIST = $dir
$code = "MapStudio/physics/core/director-clip"
node "$code/open.mjs" "$dir/release-6QMOZX/0.take.json"
node "$code/export.mjs"
node "$code/verify.mjs" release-6QMOZX
node "$code/ground.mjs" check-jeZfFg
```

重建时将后两行参数换成上一步打印的目录名。[逐帧检查](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/director-clip/check-jeZfFg/report.json) 保存每版归属、回拖、抓放事件和整段 SHA-256。

- 系统只有 `scene` 与 `grasp`。道具严格沿作者原轨道播放，没有接管动力学。工程逐帧保存 `actors[].hands.left/right` 的 `palm`、`rotation`、`pads` 和 `fingers`，均为世界坐标。掌部旋转取自掌面拟合，手指是分段蒙皮质心，掌垫以原握点为参照。没有完整骨架，保留了原交接片的手指、手套相交问题。
- `body.geometry` 对应 `systems.scene.scene.meshes[geometry].primitives` 的局部 `positions`、`indices`。绘制网格时先缩放、旋转，再平移。盒形代理用 `body.shape.size` 全尺寸和 `body.shape.offset` 局部偏移，或直接读运行帧的 `body.proxies[0]` 世界位置与朝向。不能把偏移重复加两次。
- 递出方按交接窗提供 `offer`。接收方按配置的 0.08 秒持续时间提前两帧开启 `receive`。接近期间保持握点标识稳定。没有传入原片判定结果。两件道具均 F3 拿起、F24 换手。按 [pose.mjs](pose.mjs) 将接收者两手整体沿 Z 轴平移 ±20 厘米后，均未接住。递出者 F26 / F27 张手，系统 F33 因距离过远报告抓空。此时道具仍按原轨播放。两人和道具绕世界 Y 轴转 126° 后再平移 [1.2,0.35,−2.5] 米，仍在 F24 换手。三种变换在两份工程上各撤销一次，回放摘要和文件均与原版一致。

## 松手时的地面和速度

[实测报告](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/director-clip/ground-3zjQGp/report.json) 逐包核对 `project.director`、读取摄影棚建模代码并检查移动版的实际松手事件。

**明确的数据**　两个工程均选 `Studio`，无中途切景。[摄影棚建模](D:/Cdev/DirectorStudio/Assets/Art/CoastalScenery.cs#L32) 与[盒体尺寸](D:/Cdev/DirectorStudio/Assets/Art/SetGeometry.cs#L47) 给出中心 [0,−0.13,0]、全尺寸 [62,0.26,62] 米，顶面 Y=0。场景采样本身没有地面实体。若宿主要接重力，应单独传入这个静态盒体。未启用地形的 `baseY=−0.12` 不适用。道具的 `physics.enabled=false`，打包字段 `mass=1` 为未启用的默认值，导入后 `mass=null`。两件道具都没有可用实测质量。

[导演物理设置](D:/Cdev/DirectorStudio/Assets/Runtime/PropPhysics.cs#L13) 规定世界线速度为米/秒，角速度为弧度/秒。SDK 采用右手 Y 向上、米、xyzw 四元数，导入时已完成坐标转换。

**估算的数据**　这两件道具都是单个盒形代理。按均匀质量假设，以盒中心作为质心，取松手当帧和上一帧的世界中心差乘以 24。世界角速度取两帧间最短旋转的旋转向量乘以 24。罗盘 F26、杯 F27 质心高度约 1.240、1.228 米。杯的中心偏移 [0.0155,0.05,0] 米，若直接差分物体原点，Z 向初速度会得到 −0.01090 m/s，按盒中心则约 −0.00022 m/s。该估算仅用于交接落空时初始化刚体。
