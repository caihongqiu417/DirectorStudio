# @director-studio/sdk

一个 ESM 包包含造境地图、NPC 演出、场景物理、星织技能、跨模块绑定和统一工程格式。根入口适用于 Node.js 22.16 及以上。安装时需要 npm 公共依赖或本地 npm 缓存。运行示例无需另装四个工作台、引擎、模型或显卡。

## 装入自己的项目

把交付的 tgz 放在项目目录，运行下面两条命令。

```sh
npm install ./director-studio-sdk-0.2.0.tgz
node node_modules/@director-studio/sdk/examples/rehearsal.mjs
```

要先看人物与环境联动，可运行 `node node_modules/@director-studio/sdk/examples/footsteps.mjs`。它会从积雪走到草地，记录足迹，按工程中保存的施法规则生成局部冰面，并断言范围外和到期后的地表没有变化。

### 接到自己的场景

在无界面宿主中从 `@director-studio/sdk` 导入 `createResponses`、`createLocomotion`、`createGroundprint` 等函数。三维客户端可用以下入口，宿主提供 Three.js 实例、场景、镜头和地面查询，工作台调用同一份实现。

```js
import * as sdk from '@director-studio/sdk/play'
import {createHabitat} from '@director-studio/sdk/habitat'

const world = createHabitat(stage, sdk, {rules: [
  {when:'cast', on:'any', skillId:'frost', effect:'ice', radius:3.6, strength:1, duration:8}
]})
world.reset(player)
function tick(dt, controls, events) {
  world.beforePose()
  const m = world.move(dt, player, controls)
  Object.assign(player, {x:m.x, y:m.y, z:m.z})
  avatar.root.position.copy(player)
  avatar.update(dt)
  world.step(dt, [{actor:avatar, point:player, action:'walk'}], events, m)
  world.draw(dt)
}
```

`stage` 至少提供 `THREE, scene, camera, surface(x,z,previousY), ground(x,z)`。前者地表查询返回 `{height, material, normal, water}`，无水时 water 为 null。后者返回地面高度。坐标为米，Y 向上，角色和输入朝向用弧度，风向设置为度。用 `{x,z,speed,jump}` 驱动位移。player 为带唯一 id 的世界坐标。events 传入本步的 `{type:'cast'|'hit',skillId,x,y,z}`，位置由宿主给出。每步建议 1/60 秒。渲染前调用 draw，用户手势中调用 unlock，暂停时 pause(true)，退出时 dispose。切换地表和自定义规则用 configure。可选的 `createPanel` 来自同一 habitat 入口，样式在 `@director-studio/sdk/interaction-panel.css`。

环境段是 UTF-8 JSON。用 `interactionSettings` 作校验后把设置编码到工程 `environment` 字段。引擎接入边界、可选植被标记及骨架条件见[接入说明](https://github.com/caihongqiu417/DirectorStudio/blob/main/StudioKit/ENVIRONMENT.md)。

样例可复制到自己的工程继续修改。它从空地图开始，预览并确认一条路，在路上生成两处可通行的站位。随后生成一段无对白的 NPC 演出和一份技能工程，连同四场布料参数、刚体时间轴一起序列化，再从内存重开。按作品 30 fps 逐帧采样时，宿主将第一次技能接触映射到一个刚体标记物的单次冲量，再倒带重放核对末帧。冲量映射属于这个示例，由接入方按项目规则决定。

保持台词、技能和采样频率相同，将两人距离从 3 米改到 16 米。两次共用 103 帧的演出。近处应在第 65 帧首次命中，标记物移动约 1.24 米。远处应落空且标记物位移为零。帧号从 0 起算。这里检查程序实际输出，不包含画面或配音。

## 最小用法

```js
import {
  map, npc, physics, skill, bridge, loadSkillRuntime,
  createProject, previewProject, writeProject, readProject
} from '@director-studio/sdk'

const world = map.blank('院前', 347, 'yard')
const site = map.compile(world)
const runtime = await loadSkillRuntime()
const doc = skill.emptyProject()
doc.skills.push(skill.createSkill('浮云', 'cloud'))
const schedule = bridge.skillSchedule(doc.skills, skill.actionDuration)
const cast = [{id:'a', name:'风'}, {id:'b', name:'云'}]
const take = await npc.compile({cast, ...schedule}, [
  {actor:'a', target:'b', action:'skill', skill:'cloud', text:''}
], {synthesize: async lines => lines.map(() => Buffer.alloc(0))})
const encode = value => new TextEncoder().encode(JSON.stringify(value))
const project = createProject({
  title:world.title, fps:take.fps,
  modules:{map:encode(world), npc:encode(take), skill:encode(doc),
    physics:encode(physics.cloth.project())}
})
const candidate = previewProject(project, {active:'skill'})
const reopened = readProject(writeProject(candidate))
console.log(site.world.id, runtime.sample instanceof Function, reopened.active)
```

`./project` 可单独导入，无外部依赖。每个模块保存一份原生文件的 `Uint8Array`。有贴图、模型或扩展层的地图请保存完整 .zaojing 字节。示例使用无外部资产的 world JSON。四场布料工作台用 `modules.physics`，通用 `cine/take@1` 物理镜头用 `timeline`。宿主时间轴的 fps 不会重采样各模块的文件。`previewProject` 生成副本，将指定槽设为 null 可以移除该槽。打开容器会验证分段长度和 CRC32。使用前仍应通过各模块的格式校验。

## 按能力导入

下表省略包名前缀 `@director-studio/sdk/`。全部入口见随包生成的 [ENTRIES.md](./ENTRIES.md)。

| 路径 | 用途 |
| --- | --- |
| map | 空地图、会话、提案、确认、场景编译、道路与导航。地面坐标为 XZ，Y 向上，长度为米 |
| map/assembly、map/conversation、map/landform、map/minisets、map/playability | 组合结构、对话提案、地貌过渡、小景组与可玩性评估。也可通过 map 同名属性访问 |
| map/lookdev、map/lookdev/sky、map/lookdev/local-light/solver | 画面图层、天空量测、局部灯光求解 |
| map/app/files、map/app/project-layers、map/app/travel-points | 地图文件、扩展层与路线交换。模型解码和下载需要浏览器 API |
| map/experiments/* | bay-home、frontier-grid、lane-valley、minisets、ridge-village、sketch-blocks、surface-play、works-loop 的可复用逻辑。按目录和文件的驼峰名分组，例如 sketch-blocks 的 blocks、roof、stairWalk |
| map/neural/reprojection/history | 维护重投影历史和失配标签。模型推理由宿主另外接入 |
| npc | request、plan、compile、prepare、extend、revise、validate 与按时钟推进的 Stage |
| npc/action、npc/battle、npc/blocking、npc/catalog、npc/director、npc/fight-plan、npc/group、npc/kinetics、npc/performance、npc/rhythm、npc/stage、npc/writing | 全套沙盒 SDK。按需注入 generate、synthesize、signal。示例只为无声拍点返回空 PCM |
| npc/render/* | 可独立导入的动作绑定、表情、镜头、织物、声音与特效。实际绘制或播放需提供相应的 Three.js 场景或音频环境 |
| physics | createTake、createTimeline、createSystemSet 和 createSession。用 at(tick) 采样，用完调用 dispose() |
| physics/core、physics/scene、physics/actors、physics/grasp、physics/rigid、physics/cloth、physics/environment | 时间轴、场景导入、人体、握持、刚体、布料和环境。scene.loadScene 可以直接调用包内地图编译器 |
| physics/actors/sampling、physics/actors/export、physics/actors/audit | 动作采样、导出和身体间距复核 |
| physics/cloth/stage、physics/cloth/skin、physics/cloth/self、physics/cloth/couple | 四场编辑、皮肤表面、自接触和双向耦合。physics.cloth.validate 可检查工作台参数 |
| physics/core/bind、physics/core/cache、physics/core/grade、physics/core/placement | 轨道绑定、主机缓存、地面贴合与换位，另有地形采样、视口烘焙和编辑接口 |
| skill | 工程、编辑、校验、行为、移动、槽位、连线、形态生成和内核采样 |
| skill/performance、skill/sdk/performance、skill/motion、skill/motion/service、skill/vfx | 表演增强、动作时序、骨骼和动作导入、可注入动作提供器及绘制 |
| skill/score、skill/music、skill/soundfx、skill/mixlab、skill/effectkit | 按帧编排、乐谱、音效、分轨混音与特效文档 |
| skill/brush、skill/catalog、skill/fxlab、skill/gesture、skill/intent、skill/movement、skill/traverse、skill/stageart | 笔触、形态检索、特效试验、三维笔迹、意图解析、位移、行进与舞台生成 |
| skill/app/*、skill/vfx/generator | 实际工作台使用的挂点、特效、图案、音轨和形态生成函数。其余贡献模块均保留自己的子路径 |
| bridge | navigationMarkers、bindActors、skillSchedule、createSkillTrack。通过 ID 绑定演员、站位与技能实体 |
| runtime、runtime.wasm | loadSkillWasm() 读取内核字节。loadSkillRuntime() 创建独立的 ABI 1 实例。两者均可传入 URL |
| project | createProject、previewProject、writeProject、readProject、moduleIds |

## 接入实时走位和技能

Node 宿主可从包根或 `@director-studio/sdk/play` 导入 `createPlayRuntime`。浏览器可将包内 `play-runtime.js` 和 `runtime.wasm` 放到同一个静态目录。JS 已内置 Rapier 和 Zod，分发时请保留 `LICENSE-rapier.txt` 与 `LICENSE-zod.txt`。

```js
import {createPlayRuntime} from './play-runtime.js'

export async function start(project, terrain) {
  const sim = await createPlayRuntime({
    ...project.modules, timeline:project.timeline,
    canMove(from, to, id) {
      if (!terrain.walkable(to.x, to.z, from.y)) return false
      return {...to, y:terrain.ground(to.x, to.z, from.y)}
    },
    canHit(from, to, id) {
      const y = terrain.ground(from.x, from.z)
      const end = terrain.sight(from.x, from.z, to.x-from.x, to.z-from.z, y)
      return Math.hypot(end.x-to.x, end.z-to.z) < .01
    }
  })
  let player = {id:sim.cast[0].id, x:0, y:0, z:0}
  let targets = [{id:sim.cast[1].id, x:3, y:0, z:0}]
  for (let i=0; i<180; i++) {
    const frame = sim.step(1/60, {
      player, targets, direction:{x:1,z:0}, cast:i===0 ? sim.skills[0].id : undefined
    })
    player = frame.player
    targets = frame.targets
    if (frame.hits.length) console.log(i,frame.hits)
  }
  sim.dispose()
}
```

- `skill`、`npc`、`physics`、`timeline` 支持原生对象、JSON 字符串、File、Blob、ArrayBuffer、Uint8Array。未提供技能或技能表为空时，使用默认单技能。没有 NPC 工程时提供两个占位角色。可用 `wasm` 指定技能内核 URL 或字节。
- `step` 以秒为单位。超过 1/60 秒会拆成子步，最长一次处理 1 秒。宿主负责行走与绘制，每帧写回返回的 `player` 和 `targets`。地形回调应返回是否能移动，或返回贴地后的坐标。它约束角色接近和被击位移。可选的同步回调 `canHit(from, to, id)` 检查每发飞行物相邻采样点之间的路径、近战接触和最终命中点到躯干的路径。返回 false 会阻止本次接触和冲量。飞行途中被拦截的那一发会消失，后续即使路径重新畅通也不会恢复。未绑定目标时 id 为 null。省略此回调会跳过遮挡判断。示例使用地图平面通行视线，三维遮挡可由宿主用实际高度和碰撞网格检测。
- `direction` 接受世界空间的 XZ 方向和可选 Y 分量。出手时筛选面向内的目标，再运行原技能的轨迹与接触内核。近战在出手前按星织停距接近，速度预算为每秒 5 米。远程按释放时的目标快照采样，事件发生时再校验目标当前位置。每次 `cast` 触发当前选定的单个技能。宿主决定是否接续，并负责状态效果。
- `sim.skills` 保留技能的射程和配色，`reach` 表示当前形态范围，`duration` 是动作时长，`effectDuration` 是状态时长。每帧提供 `castId`、`elapsed`、`duration`、`cooldown`、轨迹 `shots` 与不重复的 `hits`。重试时调用 `reset()`，退出时调用 `dispose()`。
- `sim.physics` 给出实际使用的响应质量、阻尼和来源。优先使用时间轴中首个动态刚体的质量和线性阻尼，其次按布料或绳索几何及密度求总质量，再回退到工作台启用的提物质量。布片阻尼可覆盖布料材质默认值。缺省质量为 0.21 kg，缺省阻尼为 2.6 s⁻¹。宿主将技能强度乘以 1.05 N·s，映射到角色在水平面上的 Rapier 代理体。为了限制极轻物件对角色移动的放大，受力后的水平速度上限为 8 m/s。

### 可选连招

`frame.triggers` 返回刚刚发生的事件。每个事件包含 `skillId`、本次施放的 `serial`、条件 `when` 和从起势开始计的秒数 `time`。同一轮的起势 start、出手 release、首次有效命中 contact、状态达到层数 active、所有发射落空 miss、动作收势 finish 各自最多出现一次。飞行中的远程技能可能先收势再命中。请按事件查线，避免在收势时将仍在飞行的技能误判为落空。

```js
// elapsed 是宿主游戏时钟，pending 由宿主维护。
for (const event of frame.triggers) {
  const next = sim.nextSkill(event.skillId, event.when)
  if (!next) continue
  pending.push({id:next.id, due:elapsed+next.delay, passive:next.passive, serial:event.serial})
}
```

`nextSkill(id, outcome)` 只查询连线。没有匹配时返回 null，匹配时返回 `{id, delay, when, passive}`。delay 是从触发事件起算的等待秒数，取自工程的 wait。字符串条件精确匹配，hit 可代替 contact。已知整招最终结果时也可传 `{hit:boolean,active?:boolean}`，先试已激活的状态线，再试命中或落空线，最后回退 finish。同条件多条连线选择等待最短的一条，等待相同时按图内顺序选择。工程含 graph 时只读其 edges，包括空图。旧工程没有 graph 时读取 link。

宿主可以对主动连招保留单个候选，到期并且上一招已经收势、冷却结束后再将下一招 ID 交给 `step` 的 `cast`。被动分支由宿主单独调度。需要并行展开全部分支与角色状态时可使用 `skill.buildSequence`。玩家取消或切换工程时清空待执行的连招，并调用 `reset()` 或 `dispose()`。

## 运行边界

- 根入口包含 Node 的文件读取和刚体后端。浏览器按需导入子路径。地图渲染入口 `map/renderer/assembly` 和 `map/lookdev/local-light/spatial` 在导入时需要 DOM。浏览器构建可将 `runtime.wasm` 放在静态服务器，再把对应 URL 传给加载助手，或直接调用 `skill.createRuntime(bytes)`。
- 地图实验的页面、示例关卡、录制器、服务器和面向特定作品的脚本留在原工程。神经增强的 detail、fast、stream、训练和显卡加速程序都需要独立环境。包中提供的重投影逻辑不会启动这些程序。
- NPC 本机模型服务、配音进程、第三方演员素材以及整套工作台的舞台和电影导出页保留在原工程。空 PCM 只适用于无台词的动作。非空对白需要提供对应的单声道语音。
- 技能的形态生成入口为 `skill.createForm`，行进入口为 `skill.planTraversal`。包中未另造 shape 或 travel 实验页。扩展的绘制、动作库和模型生成需要宿主提供资源、WebGL 或推理服务。独立检查脚本、训练数据、浏览器播放器与录屏工具不在 npm 包中。
- 物理求解采用 CPU 版 Rapier。工作台页面、素材库、缓存文件、离线批处理和 Unity、Unreal 原生接入工程由原工程提供。已导出的 JS 自动声明在部分动态数据边界仍含 any，接入时请保留各模块的运行时校验。

## 从源码重建

在含 MapStudio、NpcSandbox、SkillStudio、StudioBridge、StudioKit 的源代码根目录运行。各工作台的构建工具使用自己的锁文件，SDK 构建不会覆盖模块已有的 dist。

```sh
npm ci --prefix MapStudio
npm ci --prefix SkillStudio
npm ci --prefix MapStudio/physics
node StudioKit/sdk/build.mjs
node --test StudioKit/sdk/play.test.mjs
node StudioKit/sdk/verify.mjs --browser
```

`build.mjs` 编译两个 TypeScript 源树并提取 ESM 依赖，将技能内核、声明、JSON Schema 和联动样例写入 `StudioKit/sdk/dist`。打包时从该目录运行 `npm pack`。

`verify.mjs` 自动打包到 `StudioKit/sdk`，在全新消费目录安装 tgz，运行入口导入、四模块业务、回放和 TypeScript 严格检查。它保留 tgz 并删除临时消费目录。访问公共包需要网络或已有缓存。带 `--browser` 会额外用无头 Chrome 验证两个 DOM 入口，可通过 `STUDIO_BROWSER` 指定浏览器可执行文件。
