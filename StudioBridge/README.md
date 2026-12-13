# 技能、沙盒与地图联调

三个工作台各自安装、构建和交付。需要组合时，宿主使用 [index.mjs](index.mjs) 绑定站位、角色和时间。这个文件没有运行时包依赖。引擎适配器、UI、模型进程和素材都留在各自模块里。

[三方验收记录与复测入口](review/README.md) · [星织 18 条子线](review/skill.md) · [月桥演出](review/sandbox.md) · [造境 8 条子线](review/map.md)

| 维护范围 | 复用入口 | 默认工作台端口 |
| --- | --- | --- |
| 地图负责世界坐标、贴地、通行和导航标记 | [MapStudio/sdk/index.ts](../MapStudio/sdk/index.ts) 的 `compile`、`buildNavigation`、`walk`、`readExchange` | 47960 |
| 沙盒负责演员表、排镜、语音时钟和中断 | [NpcSandbox/sdk/index.mjs](../NpcSandbox/sdk/index.mjs) 的 `prepare`、`compile`、`revise` 和 [Stage](../NpcSandbox/sdk/stage.mjs) | 47972 |
| 技能负责参数校验、动作时长、选敌、接触与状态 | [SkillStudio/sdk/document.ts](../SkillStudio/sdk/document.ts) 的 `projectSchema`、`timeline` 和 [createRuntime](../SkillStudio/sdk/runtime.ts) | 48937 |
| 联调负责把上述结果交给宿主 | [绑定代码](index.mjs) 和 [可执行示例](stage.test.mts) | 无需服务 |

## 接入顺序

1. 读取已确认的 `mapSession.world` 和 `skillSession.accepted`。预览或取消保持原有绑定，确认后用新快照重建。跨进程传入文件时先调用各 SDK 的读取或校验接口。
2. 调用 `buildNavigation(compile(world), navigation)`，传 `navigationMarkers(graph)` 给 `bindActors`。已有交换包时可以直接用 `readExchange(data).markers`。用 `{actorId, entityId, markerId}` 显式关联沙盒字符串、技能整数和地图标记。地图世界坐标是右手系，Y 向上，单位为米。二维坐标取 XZ，三维点取 XYZ。保留落脚高度，运行时的站位不写回技能工程。地图源旋转用度，交换包用 XYZW 四元数。
3. 将 `skillSchedule(project.skills, actionDuration)` 返回的 `skills` 和 `skillSeconds` 传给沙盒。使用星织公开的 `actionDuration` 计入连发间隔、导入动作裁切与变速。月桥独立导入走 [skillCatalog](../NpcSandbox/sdk/catalog.mjs)，联合测试逐份与星织对照。单个动作超出 0.2 至 15 秒时显式报错。沙盒动作保留字不能用作技能 ID。
4. 从星织 SDK 导入 `actionDuration`、`buildSequence` 和 `createRuntime`，用 `createRuntime(bytes)` 加载配套的 `public/runtime.wasm`。下例中的 `poseAtRelease` 由宿主提供，参数含 `releaseSeconds`、`skill`、`cue`、`entities`、`target`、`behavior` 和 `passive`。返回世界坐标挂点 `{origin}` 或逐发挂点 `{origins}`，可另传 `aim` 指定瞄准点。首个实体是施法者。示例使用固定站位。移动时由宿主提供首发时刻的实体和速度，后续节点读取星织序列中的实体快照。

```js
const actors = bindActors(project.actors, navigationMarkers(graph), bindings)
const track = createSkillTrack({skills: project.skills, graph: project.graph,
  actors, runtime, actionDuration, buildSequence, releasePose: poseAtRelease})
const stage = new Stage(track)
const schedule = skillSchedule(project.skills, actionDuration)
await stage.replace(signal => prepare({...script, ...schedule}, {...providers, signal}))

function onPlayback(audioSeconds) {
  stage.tick(audioSeconds)
  return track.sample(stage.frame)
}
```

5. 已有音频或动画宿主可转发 `start`、`cue`、`stop` 和 `finish` 四个回调。按 `(stage.frame - cue.frame) / take.fps` 从起势计秒。晚到时 `stage.frame` 已包含偏移。跳过整镜由沙盒处理，中断、替换和整段结束会清空旧技能。序列结果在 `state.layers` 分层，后续节点使用实际事件触发。排镜只占用首招动作时间，后续主动节点与下一镜的冲突须由宿主处理。片尾若要留足余势，用 `buildSequence` 的 `span` 预留时长。旧版单发接入仍可传 `timeline` 直接采样单帧，组合工程须传 `buildSequence`。
6. `state.contacts` 是截至采样时刻的累计接触。按 `actors.owners.get(contact.target)` 找实际演员，地面目标 `-1` 没有演员。按镜头、枚号、目标与接触时间区分事件，避免逐帧重复触发。剧情中的目标只表达意图。判定与表现分开，伤害和游戏规则由宿主决定。

沙盒另有 [Unity 工作台适配包](../NpcSandbox/adapters/SkillStudio/README.md)，供 Cinematic Director 的 `SkillWorkbench` 使用。本目录联调的是独立 SkillStudio 的 WASM 内核。

## 并行验证

使用 Node.js 22.16 或更高版本。首次在三个模块内分别执行 `npm ci`。如果缺少 `SkillStudio/public/runtime.wasm`，在 `SkillStudio` 内使用 Zig 执行 [`node native/build.mjs`](../SkillStudio/native/build.mjs)。仓库根目录运行以下命令。

```powershell
node StudioBridge/check.mjs
```

三个模块各自执行已有的 `check` 和 `test`，同时跑联合测试。造境还运行嵌套的标准测试，`--nested` 可单独复跑这组。设定 `PACK_OUTPUT` 为含 [素材清单和 GLB](../MapStudio/tools/packs/HANDOFF.md) 的目录后也会检查素材包，缺少时明确列出跳过。任一项失败时进程返回非零。

在 `SkillStudio` 目录执行以下命令可单独复现联调，无需浏览器和模型。设置 `STUDIO_REVIEW_DIR` 后每次会新建一个目录保存可编辑副本，省略时只在内存中重开。

```powershell
$env:STUDIO_REVIEW_DIR = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'StudioBridgeReview'
node --import tsx --test ../StudioBridge/stage.test.mts ../StudioBridge/joint.test.mts
```

[基础回归](stage.test.mts) 从空工程覆盖坡地换位、跨镜余势、跳帧、中断、直接编译、多人选敌、跨高差落点、持续环绕和错误绑定。[联合验收](joint.test.mts) 用《回信》原声、星织连招和造境坡地复测第 4 镜，记录第 259 帧出手、近处第 274 帧接触与远处落空。地图和导航分开保存。单独打开月桥工程可以修改对白与镜头，完整的地图与技能判断需要组合宿主。逐帧测试不测渲染帧率或演员蒙皮。

并行工作时各模块使用独立的输出目录和本机配置。共享模型权重时保留各自的服务端口、令牌和进程所有权，显存紧张时错开大模型推理与录屏。修改对外接口时同时复测本模块与组合用例。画面、音频和引擎接入仍由对应工作台分别验收。

坐标约定可对照 [Khronos glTF 规范](https://github.com/KhronosGroup/glTF/blob/main/specification/2.0/Specification.adoc#coordinate-system-and-units)。按作品时钟采样和中断清理分别参考 [Glenn Fiedler 的时间步分析](https://gafferongames.com/post/fix_your_timestep/) 和 [Epic 的技能生命周期](https://dev.epicgames.com/documentation/en-us/unreal-engine/using-gameplay-abilities-in-unreal-engine)。
