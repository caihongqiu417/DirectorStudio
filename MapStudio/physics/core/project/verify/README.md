# 作品包独立回读

在 `MapStudio/physics` 下执行。需要已安装的 Node 依赖和 .NET SDK。本机使用 .NET 10，临时项目关闭 NuGet 源，不启动 Unity。核对工具只读工程与源轨，所有解包、编译和报告文件写入当前用户 `Documents/ZaojingReview/CinePhysics-1213/core/project/verify` 下的新目录。

```powershell
$dir = "$HOME/Documents/ZaojingReview/CinePhysics-1213/core/project/copy-bJRbtJ"
node core/project/verify/compare.test.mjs
node core/project/verify/check.mjs "$dir"
```

可在最后追加新的目录名。输出包含 `summary.json`、每例的 `N.measurements.json`、原版和副本分别解出的内容、C# 采样结果及本次使用的源码片段。某例未通过时设置非零退出码，继续核验其他例。

## 输入与范围

每例读取 `N.directorpack` 和 `N.frames.json`。轨道是连续作品帧数组，元素为 `{tick,id,position,rotation,scale}`。从松手首帧 R 到片尾，右手坐标、Y 向上、米，四元数 xyzw。若提供 `N.pose.json`，文件内容应为给方新增的完整姿势键对象。必须同时保留原有姿势键和顺序，且新增键的起始帧为 R。

默认取仓库中的三份原包，索引 0 为双人罗盘，1 为双人青釉杯，2 为自选握点青釉杯。可用输入目录下的 `inputs.json` 改成其他同类测试。相对路径从输入目录解析。每包指定一条原本没有运动键的放手道具轨。交接样例指定接收者的世界位移，穿戴样例不位移演员。

```json
[{"index":0,"original":"original.directorpack","actorOffset":[0,0,0.2]}]
```

- 复用 [ProjectPackage.Unpack](../../../../../Assets/Runtime/ProjectPackage.cs) 的实际 C# 代码，检查文件名、容量和清单，再逐项比较原包与副本中的所有附件 SHA-256。另核对 GLB 和 BVH 哈希引用。除列出的运动键、截止区间、交接参数、接收者位置和可选缓出键外，逐字段比较整份文档，包含其他演员、布景、机位、灯光和已有动画。工程文档按 JSON 值比较，忽略排版和键顺序。
- C# 复用 [PropAnimation.Sample](../../../../../Assets/Runtime/PropAnimation.cs)、[PropWear.At](../../../../../Assets/Runtime/PropWear.cs)、[PropPhysics.TryPose](../../../../../Assets/Runtime/PropPhysics.cs) 及 [交接有效期判断](../../../../../Assets/Runtime/StagePlayback.Contact.cs)。保留项目单精度采样，CPU 适配层用 System.Numerics 的 Y、X、Z 欧拉角转换。Unity 坐标反转位置 X 与四元数的 Y、Z。交接上限 R 排他，穿戴末帧 R−1 包含在内。松手后不允许交接、穿戴、物理缓存或地形跟随覆盖新键。
- 另用 [scene.loadScene 和 sampleScene](../../../scene/index.mjs) 独立解析、正序和倒序逐帧检查，以外部源轨为对照。角误差取四元数最短弧，位置用毫米，缩放取分量最大绝对差。本次回读的报警阈值为 0.001 毫米、0.0001 度和 0.000001 缩放，仅检查序列化和数值换算。
- 前段只核对作者基础运动轨和持有有效区间。真实播放器在接触阶段继续执行手掌、穿戴和角色 IK，离线读出的基础轨不能替代该阶段的最终世界姿态。CPU 适配层未调用 Unity 的 JsonUtility、ProjectFiles.Read、场景实例化、角色蒙皮或最终渲染。姿势键逐字段一致也不能证明腕部连续或手指间无相交。

## 实测

[最终三份作品包](~/Documents/ZaojingReview/CinePhysics-1213/core/project/verify/ease01/summary.json) 的 65 个松手后目标帧位置和缩放均与独立源轨一致。CPU 采样最大角差约 0.0000208 度。前 87 帧基础轨与控制区间通过，三组共 12 份附件内容未变。[旧版负对照](~/Documents/ZaojingReview/CinePhysics-1213/core/project/verify/legacy01/summary.json) 在罗盘 F50、单杯 F39 检出角差超限。
