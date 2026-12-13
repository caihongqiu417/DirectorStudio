# Unity 环境规则桥

`Assets/Adapters/EnvironmentResponse.cs` 只使用 C# 标准库和 UnityEngine。每个世界创建一个实例，由宿主提供原始地表采样。示例 `Assets/StreamingAssets/environment.json` 是从工作台保存的统一工程提取的环境段，第一项技能施法后在半径 3.6 米内结冰 8 秒。

## 接入自己的工程

在含有 `sdk/project.mjs` 的 StudioKit 目录运行以下命令。输出使用新文件名，保留内置验收样例。

```sh
node --input-type=module -e "import fs from 'node:fs'; import {readProject} from './sdk/project.mjs'; const p=readProject(fs.readFileSync(process.argv[1])); if(!p.environment)throw Error('请在工作台保存环境规则'); fs.writeFileSync(process.argv[2],p.environment,{flag:'wx'})" Your.directorproject YourEnvironment.json
```

把 JSON 文件作为 TextAsset 传给脚本或从应用已有的加载流程取得 UTF-8 字符串。源采样和事件位置使用同一套 Unity 世界坐标，Y 向上，长度为米，时间为秒。跨端输入只在边界转换一次。SkillRuntime 的 `.pos.World` 已将 X 取反。

```csharp
using DirectorStudio;
using UnityEngine;

// 示例为原始水底高度 -0.45 米，水面高度 0.15 米，替换为场景的真实查询。
var env = new EnvironmentResponse(json, p =>
    new EnvironmentResponse.Surface("soil", -.45f, .15f, .84f));
env.Created += r => Debug.Log($"开始 {r.effect} #{r.id} {r.position}");
env.Ended += r => Debug.Log($"结束 #{r.id}");

// 在每个模拟步开始时执行一次
env.Advance(Time.fixedDeltaTime);
env.TrackActor(actorId, feet, velocity, grounded);

// 分别在技能释放、首次命中回调中触发一次
env.Trigger("cast", casterPosition, skillId);
env.Trigger("hit", contactPosition, skillId);

// 由移动控制器读取结果
var support = env.Query(feet);
float grip = support.friction;
```

- `TrackActor` 按接地移动距离累计，每 0.72 米产生脚步，速度超过 3.4 米/秒额外触发疾跑。也可直接发送动画的 `step` 事件，两条路径选一条。离场时调用 `ForgetActor`。
- 规则按触发类型、当前地表和技能编号过滤。未匹配的 cast、hit、land 仍有默认反馈，事件中 `fallback` 为 true。风、尘、叶、波浪由订阅方驱动显示。回调只消费通知，避免在回调内再次修改同一实例。
- 积雪覆盖水面时结冰，冻结后 `height` 变为水面高度，`water` 为空。局部效果按创建次序叠加，过期后重新查询下层和场景。最多同时保留 64 个区域。重置、淘汰、到期均发送 Ended。
- 桥不修改原 Station 场景、碰撞体或 PhysicMaterial。移动、视觉和声音由接入方使用查询及事件结果驱动。出生点、音量、风场和姿态不由此桥处理。

## 在 Windows x64 上复验

使用 Unity 2022.3.62f3c1。通过 StudioKit 的 Open-Unity.cmd 建立全新的 Station-Offline 副本，在 Unity 菜单选择 **Tools → Director Studio → Verify Environment**。已有的 Station-Offline 不会自动同步新增源码。探针使用工程内的 SkillRuntime.dll 和技能样例，桥本身不需要该插件。

批处理使用未被打开的独立副本，PowerShell 示例从 StudioKit 目录运行。将 UNITY_STATION_EDITOR 设为对应版本的 Unity.exe 路径。使用 Open-Unity.cmd 创建的副本已含原工程所需的 Newtonsoft.Json.dll。

```powershell
$env:ALLUSERSPROFILE = $env:ProgramData
$copy = (Resolve-Path ./Station-Offline).Path
$log = Join-Path $copy EnvironmentProbe.log
$run = Start-Process -FilePath $env:UNITY_STATION_EDITOR -WindowStyle Hidden -Wait -PassThru -ArgumentList @(
    '-noUpm','-batchmode','-nographics','-projectPath',('"' + $copy + '"'),
    '-executeMethod','EnvironmentProbe.Verify','-quit','-logFile',('"' + $log + '"'))
if ($run.ExitCode -ne 0 -or !(Select-String -Path $log -Pattern 'ENV_PASS' -Quiet)) { throw "请查看 $log" }
Select-String -Path $log -Pattern 'ENV_'
```

探针遍历原生技能第 0 至 60 帧。样例第 11 帧首次释放及命中，命中点来自原生运行时。环境时钟独立按 30 Hz 检查第 239 步仍冻结和第 240 步恢复，摩擦系数从 0.045 回到 0.84。其余测试使用附加规则及可控水面、草地，验证技能和地表过滤、限时融化、步行积雪、疾跑、腾空和配置错误时保留先前状态。
