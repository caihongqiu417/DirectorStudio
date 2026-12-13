# 在 Unity 播放 NPC 沙盒作品

复制本目录即可接入。目标是 Unity 6 桌面客户端，运行时只依赖内置模块。通过 Package Manager 的 **Install package from disk** 选择本目录的 `package.json`，再从 Samples 导入「首次排演」。自己的程序集引用 `NpcSandbox.Unity`。

1. 在带 AudioListener 的空场景中新建一个对象，挂上 `FirstTake`。它会自动添加 `NpcPlayer`。
2. 把示例里的 `Rehearsal.json` 拖给 Take，进入播放模式。在 Console 检查第 0、48、78、114 帧的动作。示例台本无声，任何从沙盒导出的含 PCM 的 v1 作品都能用相同方式播放。
3. 要让模型编排，请先运行沙盒的本地服务，清空 Take 并在 Story 填入剧情。默认地址为 `http://127.0.0.1:47972/api/prepare`，默认超时 240 秒。提交的图片是 data URL，视频先按时间顺序抽成最多四张图片。
4. 在每个演员身上添加 `NpcAnimator`，指定 Player、Actor 编号和动作对应的完整状态路径，例如 `speak` 对应 `Base Layer.Talk`，Resting State 对应 `Base Layer.Idle`。默认在 0.12 秒内过渡。要走到对方面前，请在自己的导航或根运动组件里读取目标编号。包不修改角色位置。

## 最小调用

```csharp
using NpcSandbox.Unity;
using UnityEngine;

public sealed class Rehearsal : MonoBehaviour
{
    public NpcPlayer player;
    public TextAsset work;

    void OnEnable()
    {
        player.CueStarted += ShowLine;
        player.SkillRequested += TryCast;
    }

    void OnDisable()
    {
        player.CueStarted -= ShowLine;
        player.SkillRequested -= TryCast;
    }

    void Start() => player.PlayJson(work.text);
    void ShowLine(Cue cue) => Debug.Log(cue.actor + "　" + cue.text);
    void TryCast(Cue cue)
    {
        if (cue.skill == "pulse") Debug.Log("这里向宿主请求施法 " + cue.target);
    }
}
```

把示例中的日志换成自己的字幕和技能组件。技能请求只给出谁想对谁用什么技能。宿主核验演员、允许的技能、冷却、姿态与场景，自己判定接触和结果。通用 `NpcAnimator` 不会替宿主启动技能动作。需要把技能写入已有 Cinematic Director 工程时，可另装 [技能桥](../SkillStudio/README.md)。

## 让《破阵》的技能请求播放角色动画

1. 导入「首次排演」示例，或把 [NpcSkillAnimator.cs](Samples~/FirstTake/NpcSkillAnimator.cs) 复制到项目的 Assets 目录。若使用自有程序集，引用 `NpcSandbox.Unity`。把 [eclipse.take.json](../../examples/eclipse.take.json) 作为 TextAsset 拖入 FirstTake 的 Take 槽。
2. 在 FirstTake 所在物体添加 **Npc Skill Animator**。Player 留空时读取本物体的 NpcPlayer。若组件挂在其他物体上，拖入同一个播放器。每个演员需有自己的 Animator 和已配置的 Controller。按下表添加五行 Bindings，Layer 均为 0，Resting State 填 `Base Layer.Idle`。把示例状态名改成项目中的完整路径，同一演员和技能组合只填一行。

| Actor | Skill | Animator | State |
|---|---|---|---|
| `a` | `tide-pulse` | 霜翎 | `Base Layer.Tide` |
| `a` | `starfall` | 霜翎 | `Base Layer.Starfall` |
| `b` | `amber-arc` | 烬罗 | `Base Layer.Arc` |
| `c` | `tide-pulse` | 星璃 | `Base Layer.Tide` |
| `d` | `violet-bolt` | 玄烛 | `Base Layer.Bolt` |

3. 在各角色的 `NpcAnimator` 上另配普通动作。给 `a`、`c` 的 `speak` 绑定说话状态，给 `b` 的 `approach` 绑定走近状态。播放后，作品第 0 帧应由 `b` 起势，第 55 帧切到 `a`，第 701 帧由 `a` 播放末招。镜内对白由 NpcPlayer 播放一次。

**跳帧与停演。** `SkillRequested` 只传 Cue。示例读取 `lateFrames = player.Frame - cue.frame`，从 `lateFrames / player.Fps` 秒切入技能动画，整镜过期会跳过。请让动画时长与作品匹配，示例不自动变速。技能或待机状态、Animator、层或 ID 配置缺失时会警告并跳过该动作。镜头结束、中断、正常结束或示例组件停用时，若 Animator 仍可用，当前技能会返回待机。重新启用组件后从下一次事件开始接收。

**排演与游戏。** 该组件收到请求即播放施法动作，只控制发起者的 Animator。技能授权、转向目标、移动、接触和受击由宿主处理。正式游戏若须等服务器批准后才播放，请把示例里的状态切换放在批准回调中，并再次核对当前作品和镜头是否仍有效。避免由两处同时启动同一个动作。

## 指定一镜，或改完台词后重播

以下代码在持有 `NpcPlayer player` 的脚本中使用。镜号从 1 开始，动作可以是 `speak`、`listen`、`approach`、`retreat`、`guard`、`react` 或允许的技能编号。

```csharp
var request = new PrepareRequest {
    story = "阿云在山路上遇见文笙，演示微光术。",
    cast = new[] { new CastMember { id = "a", name = "阿云" },
                   new CastMember { id = "b", name = "文笙" } },
    skills = new[] { "pulse" },
    pins = new[] { new Pin { shot = 3, actor = "a", action = "pulse" } }
};
player.Prepare(request);
```

用 `LastJson` 保存最近一次成功载入的整段作品。回放结束后可以直接调用 `Revise`，首个参数是从 0 开始的下标。它向同一服务的 `/api/revise` 提交原作和改动，只重新合成指定镜头，其他镜头的声音保留。下例修改第一句，并把机位标记为全景。机位标记可选 `auto`、`wide`、`pair`、`close`，由宿主读取 `cue.camera` 控制相机。

```csharp
var original = player.LastJson;
var first = JsonUtility.FromJson<Take>(original).cues[0];
player.Revise(0, new Beat {
    actor = first.actor, target = first.target, action = first.action,
    skill = first.skill, text = "小声点，萤火快要醒了。"
}, camera: "wide");
```

要让模型代改一句，可同时传入 `instruction`。要重排多个镜头并重新配音，可先修改 `beats` 再提交整个编辑请求。

```csharp
var take = JsonUtility.FromJson<Take>(player.LastJson);
var edit = new EditRequest {
    cast = take.cast, skills = take.skills,
    beats = System.Array.ConvertAll(take.cues, c => new Beat {
        actor = c.actor, target = c.target, action = c.action, text = c.text, skill = c.skill
    })
};
edit.beats[0].text = "小声点，萤火快要醒了。";
player.Prepare(edit);
```

使用自定义技能时给 `edit.skillSeconds` 传入宿主的秒数字典，或调用选装桥的 `Configure`。把原始 `LastJson` 单独保留便于比较。台本内不认识的字段会被 Unity 的 JsonUtility 忽略。

## 时钟、取消和边界

- `PlayJson` 和 `Prepare` 都异步准备整段作品。新请求立即取消上一段，显式中止调用 `Interrupt()`。换段、停用和主动中止会停止该组件自己的 AudioSource，并忽略迟到的网络与解码结果。已有 BGM 不受影响。
- `Busy` 含下载和解码时间，`Scheduled` 表示已用音频时钟确定开演时间。准备中 `Frame` 为 −1，首帧为 0，结束时为总帧数。正常结束触发 `Finished`，中止触发 `Interrupted`，失败触发 `Failed`。字幕在 `CueEnded` 或 `Interrupted` 清理。回调在 Unity 主线程发出，请勿改写事件传入的对象。
- v1 作品为 30 fps，2 至 8 人，1 至 40 拍，总长最多四分钟。单声道 24 kHz、16 位小端 PCM 在后台解码，按起始帧合成一条整段音轨。音轨复制到 AudioClip 的工作在开演前由主线程完成。每分钟语音对应约 5.5 MiB 浮点样本，另有 JSON、解码副本和 Unity 音频缓冲。长段建议分开排演。
- 预留 80 毫秒后通过 [AudioSource.PlayScheduled](https://docs.unity3d.com/6000.0/Documentation/ScriptReference/AudioSource.PlayScheduled.html) 开始。每帧以 [AudioSettings.dspTime](https://docs.unity3d.com/6000.0/Documentation/ScriptReference/AudioSettings-dspTime.html) 推算作品位置。主线程停顿后跳过完全过期的动作，不补发技能。首次模型生成、设备输出缓冲、主线程卡顿和动画资源质量仍会影响体验。暂停请同步处理音频和演员时钟。此实现需要可工作的 DSP 时钟及线程池，未在 WebGL 和禁音服务器上测试。
- 包不包含通用角色资产、导航、口型驱动或技能结算。动画状态通过 [CrossFadeInFixedTime](https://docs.unity3d.com/6000.0/Documentation/ScriptReference/Animator.CrossFadeInFixedTime.html) 在同一 Animator 层切换，骨骼姿势与足部稳定性须在实际演员上复核。

## 复测

在本目录运行以下命令，路径换成本机 Unity。脚本在指定目录下新建唯一的临时工程，日志和工程保留在该目录，回环服务只监听随机本机端口。

```powershell
python Verification~/verify.py D:/ProgramFiles/Unity6.2/Editor/Unity.exe --root C:/Temp
```

Windows、Unity 6000.2.6f2 的独立工程已进入播放模式，通过了两次本机 HTTP 请求、延迟回复取消、24 kHz PCM 正负极值、真实 DSP 时钟第 0 帧对白与第 15 帧技能、播放中停音、动作回调中取消、不合法片段拒绝。另一次测试中，无声示例原定第 48 帧的倾听回调在第 51 帧发出，晚 100 毫秒，下一拍仍在第 78 帧发出。

默认回环服务按固定内容返回。加上 `--sandbox D:/Cdev/DirectorStudio/NpcSandbox` 可另外启动独立的本机沙盒，加载 `examples/moon.take.json`，用 Windows 语音重新合成第一镜并在 Unity 中按原速播放。脚本逐个核对后续镜头保留的 PCM 和起始帧偏移。测试未测量线上模型耗时、实际扬声器延迟和特定角色的动画观感。

2026 年 12 月 12 日在 Unity 6000.2.6f2 中同时启用技能桥、真实服务和 Windows 语音。把第一镜改成「刚收到这封信吗？」并选全景，作品从 310 帧变成 309 帧。余下五镜的 PCM 逐字节相同，起点各提前一帧。整段实际收到六次动作回调，分别在第 0、55、91、146、191、259 帧。
