# NPC Stage · UE5 源码插件

把 `NpcStage` 复制到自己工程的 `Plugins/NpcStage`，编译一次项目的 Editor 目标。纯蓝图项目先添加一个空 C++ 类，以便本机工具链编译源码插件。运行时只用引擎自带模块。

**四人战斗从 [《破阵》蓝图接线示例](Examples/Eclipse.md) 开始。** 复用同一个组件，按四个角色 ID 和四个技能 ID 绑定关卡里的角色与 Montage。随附[映射清单](Examples/eclipse.bindings.json)和[离线检查脚本](Examples/check_bindings.py)。双人对白可先按下面三步试演。

## 三步离线试演

1. 将沙盒的 [letter.take.json](../../../examples/letter.take.json) 放到 `Content/NPC/letter.take.json`。打包游戏时在 Packaging 的 **Additional Non-Asset Directories to Package** 加入 `NPC`。
2. 在场景中的一个 Actor 蓝图添加 **Npc Stage Component**，只加一个即可。为组件添加 **On Cue** 事件，拆开 Cue，先把 Text 接到 **Print String**。再将 **On Error** 的 Reason 接到 **Print String**。
3. 在 **BeginPlay** 调用 **Play Project Take**，输入 `NPC/letter.take.json`。按 Play，在离线状态也能听到整段对白。接入自己的场景时，按 Actor Id 与 Target Id 查表，找到关卡中的角色。示例里是 `a` 和 `b`。

若项目已有 JSON 字符串，直接用 **Play Json**。C++ 宿主在自己的 Build.cs 依赖项中添加 `"NpcStage"`，在 .cpp 包含 `NpcStageComponent.h`。例如把下面的语句放在已有 Actor 的 BeginPlay 中。

```cpp
if (auto* Stage = FindComponentByClass<UNpcStageComponent>())
{
    Stage->PlayProjectTake(TEXT("NPC/letter.take.json"));
}
```

## 接入游戏

| 事件 | 宿主处理 |
|---|---|
| On Cue | 读取 Actor Id、Target Id、Action、Skill、Text 和 Camera。根据本地演员表播放动画、移动或尝试发动技能，按需要切换镜头 |
| On Cue End | 清掉这句的字幕，退出对应动作 |
| On Interrupted | 立即清掉旧的字幕，停止旧动作。打断后不会再收到这一段的 On Cue End 或 On Finished |
| On Finished | 正常播完，允许改戏或播放下一段 |
| On Error | 显示解析或网络错误，允许重试 |

动作包括 `speak`、`listen`、`approach`、`retreat`、`guard`、`skill`、`react`。任何一种都能有台词。双人示例 `letter.take.json` 第四拍的 `skill` 带 `tide-pulse`，可绑定项目自己的技能或 Montage。**只允许宿主注册过的技能**，把技能请求交给本地逻辑或权威服务器检查，由游戏判断是否命中。Camera 的 `auto`、`wide`、`pair` 和 `close` 只提供机位建议。

Current Frame 与 Cue.Frame 从 0 开始，时长为 Cue.Frames / Frames Per Second 秒。掉帧后仅触发仍有效的动作，可用 (Current Frame − Cue.Frame) / Frames Per Second 算出应从动画的第几秒接入。插件跳过整个有效期都错过的动作。

## 直接请求本机沙盒

启动沙盒后调用 **Prepare And Play**，传入如下请求字符串。默认 POST 到 `http://127.0.0.1:47972/api/prepare`，可在组件中改 Prepare URL。

```json
{
  "story": "守桥人想拦下信使。信使说出只有姐姐知道的暗号，守桥人让路。",
  "cast": [{"id":"a","name":"阿澈"},{"id":"b","name":"小满"}],
  "skills": ["tide-pulse"]
}
```

查看修改前后的表演时，保存两份 JSON，分别调用 Play Json 即可。游戏中调用 **Interrupt** 会停止本段声音和动作通知，使此前的 HTTP 请求与后台解码失效。新一次播放或生成也会先打断旧段。若服务器仍在释放上一个任务，可能返回 HTTP 409，稍后重试。UI 可分别读取 Preparing 和 Playing。

## 性能与范围

- 作品 v1 固定 30 fps，2 至 8 名演员，最多 40 拍，最长 240 秒。后台解码所有 24 kHz 单声道 16 位小端 PCM，依照开始帧放到同一条音轨。完整音轨占 48,000 字节/秒，另需 JSON 和解码时的临时内存。
- 使用世界音频时钟按原速调度，游戏暂停时一起暂停。声音以单条 2D 音轨输出，无音频设备时仍调度事件。外设缓冲和渲染帧率会影响实际声画偏差。
- 插件未包含角色资源、口型、镜头控制器、技能执行器和联机复制。动画混合、游戏时钟变速及多人同步由宿主处理。模型和语音服务只在生成或改戏时使用。

## 空工程复测

在 NpcStage 目录用 Python 3 在 Windows 运行，替换引擎路径。脚本新建临时 C++ 工程，复制插件源码，编译 Editor，使用 NullRHI 和 NoSound 验证导出作品、异常数据、声轨样本位置、跳帧和打断。工程位置和日志会保留。

```powershell
python Tests/verify.py "D:\Epic Games\UE_5.8\Engine" --temp C:\Temp --take ../../../examples/letter.take.json
```

2026-12-12 在 UE 5.8.1 Win64 Development Editor 空工程编译通过。自动化测试 `NpcStage.ReadTake` 与 `NpcStage.CueClock` 都通过。读取 `letter.take.json` 得到 6 拍、437 帧、699,200 字节 PCM。未在 UE 中实听音频，也未实测网络生成、骨骼动画或打包客户端。
