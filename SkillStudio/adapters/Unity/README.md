# Unity 运行时接入

1. 在 Windows x64 按 [构建说明](../../native/README.md) 编译动态库。将 Release/SkillRuntime.dll 放到 Unity 工程的 Assets/Plugins/x86_64 中，复制 [SkillRuntime.cs](SkillRuntime.cs) 到 Assets 下。启用 Unity JSON 序列化模块。运行时无需 Editor 目录。
2. 传入 SDK 已校验的 UTF-8 `skillstudio/project@1` 文本和技能下标。角色数组第一位为施放者。首发前用宿主角色的脚底坐标、速度和体型更新 Actors，`Point.FromWorld` 把 Unity 世界坐标 (x,y,z) 米转为 SDK 坐标 (−x,y,z) 米。方向和速度也按此转换，半径及身高保持米。
3. 从起势计秒。挂点用**第一枚发射时**的世界位置。每个施放实例保存一份不可变的首发快照，Motion 返回的脚底位置不要回写到这个快照。多发技能可在 Sample 第三个参数传入各发离手时的挂点数组，用 Point.FromWorld 逐一转换。

```csharp
using var runtime = new SkillStudio.SkillRuntime(projectJson, 0);
runtime.Aim = groundTarget.position;
runtime.Sample(elapsedSeconds, socketAtRelease);
for (int i = 0; i < runtime.ShotCount; ++i) {
    var s = runtime.GetShot(i);
    if (s.ended == 0) projectileTransforms[s.id].position = s.pos.World;
}
targetRoot.position = runtime.Motion[1].pos.World;
```

示例假设已创建对应数量的弹体并至少有两名角色。实际组件在起势时构造 runtime，每帧调用 Sample，结束或取消时 Dispose。GetTrailPoint、GetContact、GetStatus 分别读取轨迹点、累计接触和当前状态。ended 的条目只保留衰减尾迹。激活状态和免疫按 [运行时约定](../../native/README.md) 处理。宿主自行映射粒子、动作、声音和镜头。

独立批处理用例见 [SkillProbe.cs](Editor/SkillProbe.cs)，[三端验证](../../native/hosts.md) 会在临时目录新建工程。
