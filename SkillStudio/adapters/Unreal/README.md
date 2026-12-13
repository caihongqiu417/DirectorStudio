# Unreal Engine C++ 接入

本目录是 UE 5.8 原生模块示例。运行 [三端验证](../../native/hosts.md) 会把示例复制到新目录，再将同版 [skill.h](../../native/skill.h) 与 [skill.cpp](../../native/skill.cpp) 放进 Source/SkillReview，避免独立维护多份内核。不要直接打开此处的 uproject。

集成时将两个内核文件及 [SkillRuntime.h](Source/SkillReview/SkillRuntime.h)、[SkillRuntime.cpp](Source/SkillReview/SkillRuntime.cpp)、[SkillPath.h](Source/SkillReview/SkillPath.h) 放进项目模块，依赖 Core、Json。建议参考 [Build.cs](Source/SkillReview/SkillReview.Build.cs) 让内核独立编译，防止项目预编译头改变类型和宏。Commandlet 和 Target 文件只给隔离测试使用。

```cpp
FSkillRuntime Runtime;
if (!Runtime.Load(ProjectJson, 0)) return;
Runtime.Cast.aim = FSkillRuntime::ToSDK(WorldAimCm);
auto Frame = MakeUnique<SkFrame>();
TArray<SkMotion> Motion;
if (!Runtime.Sample(ElapsedSeconds, SocketAtReleaseCm, *Frame, &Motion)) return;
for (int32 Index = 0; Index < Frame->shot_count; ++Index) {
    const auto& Shot = Frame->shots[Index];
    if (!Shot.ended) Projectiles[Shot.id]->SetActorLocation(FSkillRuntime::ToWorld(Shot.pos));
}
```

输入是 SDK 已校验的 `skillstudio/project@1` JSON 文本。示例假设已按弹体编号分配 Actor。每次施放保留一份 Runtime 和首发挂点，重复使用 Frame 和 Motion，每帧用从起势算起的秒数调用 Sample。首发时的角色脚底、速度和体型保存在 Actors 中。使用 Motion 的当前脚底和速度同步角色。UE 坐标 (x,y,z) 厘米转为 SDK (x/100,z/100,y/100) 米，速度同理，SDK 半径和身高都用米。联系人编号与角色 ID 对应，状态用 [skill.h](../../native/skill.h) 的 SkEffect。映射到 Niagara、动画及镜头由宿主负责。

多发时可把各发离手时刻的挂点用 ToSDK 转为 TArray<SkPoint>，将其地址传入 Sample 的第五个参数。[SkillProbeCommandlet.cpp](Source/SkillReview/SkillProbeCommandlet.cpp) 在 UE 进程内直接调用原生内核，输出逐帧 CSV。此用例不依赖 Python 或蓝图。
