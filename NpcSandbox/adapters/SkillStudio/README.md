# 将 NPC 的技能排入工作台

这是独立选装包。使用 Unity Package Manager 的 **Install package from disk** 依次安装宿主的 `com.cinematic.director`、[NPC 播放包](../Unity/README.md) 和本目录的 `package.json`。使用 asmdef 的宿主需引用 `CinematicDirector.Runtime`、`NpcSandbox.Unity` 和 `NpcSandbox.SkillStudio`。本包针对 Cinematic Director 0.2.2 的 `SkillWorkbench`，不依赖另一个旧版片场的 `.director` 格式。

## 接入片场

以下方法供宿主依次在点击排演、打开预览和用户确认时调用。传入当前工作台持有的 `SkillWorkbench`、演员数据和两位演员在当前工程内的真实 ID。用 `SkillWorkbench.Rebuild(project.skills)` 可以给新建的工作台绑定既有工程，运行中已有工作台时直接复用。

```csharp
using System.Collections.Generic;
using CinematicDirector;
using NpcSandbox.Unity;
using NpcSandbox.SkillStudio;
using UnityEngine;

public sealed class SceneSkills
{
    readonly SkillStudioBridge bridge;
    readonly NpcPlayer player;
    Take pending;
    float start;

    public SceneSkills(NpcPlayer player, SkillWorkbench board, CastData cast, string first, string second)
    {
        this.player = player;
        bridge = new SkillStudioBridge(board, cast,
            new Dictionary<string, string> { ["a"] = first, ["b"] = second });
    }

    public void Rehearse()
    {
        var script = new PrepareRequest {
            story = "阿云要给文笙看水面的涟漪。",
            cast = new[] { new CastMember { id = "a", name = "阿云" },
                           new CastMember { id = "b", name = "文笙" } },
            pins = new[] { new Pin { shot = 3, actor = "a", action = "tide-pulse" } }
        };
        bridge.Configure(script, "tide-pulse");
        player.Prepare(script);
    }

    public SkillStudioBridge.Placement[] Preview(float atSeconds)
    {
        pending = JsonUtility.FromJson<Take>(player.LastJson);
        start = atSeconds;
        return bridge.Preview(pending, start);
    }

    public SkillUse[] Confirm() => bridge.Apply(pending, start);
}
```

- **准备**。把 `tide-pulse` 换成宿主已登记并允许使用的技能 ID。`Configure` 从 `board.Data.skills` 读取 `SkillDefinition.Duration`，包含起势、生效和收势。允许 0.2 至 15 秒。修改台词后重配音时，也可给 `EditRequest` 调用同一个方法。
- **预览**。在 `player.Finished` 后显示技能、施法者、意向目标、总时长及计划秒数。第 78 帧若从宿主第 3 秒插入，其技能起点为 5.6 秒。台本过短、映射失效或技能在重拍期间被改长时，预览会抛出 `ArgumentException`。请在界面显示原因并先修订排演。
- **确认**。`Apply` 重新校验整段，再对每个技能调用 `SkillWorkbench.Place`，返回新增的 `SkillUse`。同一桥实例再次确认会替换上次由它添加的记录，原先手排的其他记录保留。切换工程时重新创建桥。宿主负责撤销、工程总长、存盘和处理与其他片段的时间冲突。
- **接触**。`SkillUse` 记录技能、施法者和开始秒数，意向目标只出现在预览内。请复用宿主的 `SkillWorkbench.Evaluate` 和 `Contacts` 检查实际受影响的对象及遮挡。本桥不写入命中、不改变走位、不会因播放或重播自动改工程。

## 隔离验证

在本目录运行以下命令。可将两个参数换成本机路径。测试将宿主 Runtime 下的 C# 源码、程序集定义和着色器复制到临时工程，原工程和美术资源不参与改写。

```powershell
python ../Unity/Verification~/verify.py D:/ProgramFiles/Unity6.2/Editor/Unity.exe --root C:/Temp --director D:/Cdev/UnityDirectorKit/Packages/com.cinematic.director
```

检查日志中的 `NPC_TEST_SKILLS_OK`。2026 年 12 月 12 日在 Unity 6000.2.6f2 中编译了宿主 0.2.2 的运行时代码。真实工作台把演员 a 映射到 cast2，第 78 帧的技能在宿主第 5.6 秒写入。技能变长至无法放入该镜后，原记录保留。恢复原时长并重新确认后，手排技能仍在，重拍技能只有一条。未加载角色模型，未测量最终蒙皮接触和技能观感。
