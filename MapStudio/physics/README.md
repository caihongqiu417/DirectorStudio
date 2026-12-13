# 场景物理 SDK

本目录可独立复制给接入方。Node.js 22.16 及以上版本可直接运行 ESM 入口 [index.mjs](./index.mjs)。刚体计算使用 CPU 版 Rapier WebAssembly，场景读取使用 Three.js 的数学类和 fflate。默认演示和测试无需 Unity、Unreal、浏览器、Python、模型文件或图形设备。

## 快速运行

在包含本文件的目录执行以下命令。首次安装需要 npm 软件源或已有缓存。

```shell
npm ci
npm run demo
npm test
```

[演示源码](./demo.mjs) 会构造水池和质量为 1.8 千克的球，以每秒 24 帧模拟 96 帧，并打印首次入水帧、末帧高度和浮力。运行 `npm run demo -- float.take.json` 可以另存工程，已有同名文件时会报错。修改 `dropTake(6)` 可观察重球沉底。

复制本目录到仓库外运行时，测试输出会标出缺少导演片场 BVH 或交接工程的五个用例。完整仓库会自动读入原有素材。另设 `ACTOR_REPORTS` 可复查同版代码刚生成的动作报告。旧版报告可能与新解算结果不一致。

## 打开可编辑的物理镜头

完整仓库中运行 `npm run build:studio`，用 Chrome 或 Edge 打开 `dist/studio.html`。独立复制 SDK 时可用自己的镜头执行 `node core/studio/build.mjs my.take.json my-studio.html`。两种方式都把编辑器、原始镜头和求解器封装成单个离线页面。[镜头工作台](./core/studio/README.md) 说明如何试拍、确认、撤销、保存和接入同源宿主。

## 从其他项目调用

在本目录执行 `npm pack`，再在接入项目运行 `npm install /path/to/director-studio-scene-physics-0.1.0.tgz`。也可以将目录直接放进项目，改为从相对路径 `./physics/index.mjs` 导入。后者应先在 physics 目录执行 `npm ci`。部署到服务时可用 `npm ci --omit=dev` 省略录制工具。

```js
import {readFile} from 'node:fs/promises'
import {createTake, createSession} from '@director-studio/scene-physics'

const source = JSON.parse(await readFile('float.take.json', 'utf8'))
const session = createSession(source)
const edited = session.project
edited.systems.rigid.bodies.find(b => b.id === 'ball').mass = 6
edited.systems.environment.probes[0].mass = 6
const preview = session.propose(edited)
const timeline = createTake(preview.project)
try {
  for (let i = 0; i < timeline.length; i++) {
    const {tick, bodies, events} = timeline.at(i)
    if (events.length) console.log(tick, bodies, events)
  }
  console.log('回到第 6 帧', timeline.at(6).channels.environment.contacts)
} finally {
  timeline.dispose()
}
// 在确认按钮的处理函数中调用 session.approve(preview.id)
// 若用户放弃，则调用 session.discard(preview.id)
```

保存时写入确认后的 `session.project`。预览、撤销和重做均返回带 ID 的候选。发起新预览会让上一个 ID 失效。每个候选单独创建时间轴，用同一帧号对照。切换相机只读帧，不会重置仿真。

## 接入地图与 NPC

已有地图交换包时，可以直接读含 `manifest.json` 的目录或压缩包。读取原始 `.zaojing` 工程时，优先显式传入地图 SDK，例如 `scene.loadScene(path, {sdk: worldSDK})`。也支持同仓库的 `MapStudio/dist/sdk` 构建或安装的 `@director-studio/world-sdk`。原始布局主要提供位姿和代理，若要查询可见网格，同时传入配套的 `exchangePath`。

```js
import {scene, createSystemSet, createTimeline} from '@director-studio/scene-physics'

export async function openShot(exchangePath, npcFrames, fps = 30) {
  const layout = await scene.loadScene(exchangePath, {fps})
  const {bodies, skipped} = scene.rigidInputs(scene.sampleScene(layout))
  if (skipped.length) console.warn('需另配碰撞体', skipped)
  const systems = createSystemSet({
    scene: {scene: layout}, actors: {}, grasp: {}, rigid: {bodies}
  })
  return createTimeline({
    fps, length: npcFrames.length, systems,
    sample: tick => ({actors: npcFrames[tick]})
  })
}
```

`npcFrames[tick]` 是演员数组。一个最小样本为 `[{id:'guest', joints:{LeftHand:[0,1,0]}}]`。宿主将导航位置和骨骼姿态转换为世界坐标后采样，读取 `frame.actors`、`frame.bodies`、`frame.events` 和 `frame.channels`，并在结束时调用 `timeline.dispose()`。只有路径或对话的 NPC 还需由宿主提供骨骼、手掌或交互意图。需要手部推物时配置 `rigid.proxies`。需要某个道具受力移动时，给相应刚体设置 `mode: 'dynamic'` 和正数 `mass`，并将其 ID 加入时间轴的 `dynamicIds`，避免后续帧恢复地图初始位置。

## 约定与边界

世界空间使用右手系，Y 向上，长度用米、质量用千克、时间用秒、角度用弧度，四元数按 xyzw 排列。作品帧从 0 开始，`dt=1/fps`。倒退时恢复检查点并按正向时间重算。每个对象或演员都使用稳定且唯一的字符串 ID。`scene.hostPose` 可在 Unity 或 Unreal 与 SDK 坐标之间转换。

| 顺序 | 模块 | 宿主应留意的输出 |
| --- | --- | --- |
| 1 | [scene](./scene/README.md) | 地图、导演工程、场景覆盖层、代理与锚点，未支持的碰撞体见 skipped |
| 2 | [actors](./actors/README.md) | 骨点、支撑和诊断，使用几何代理 |
| 3 | [grasp](./grasp/README.md) | 持有人、接触、转交与松手事件 |
| 4 | [rigid](./rigid/README.md) | 位姿、支撑载荷、铰链和滑轨，区分帧内碰撞和帧末接触 |
| 5 | [cloth](./cloth/README.md) | 三角网格、绳段和碰撞指标，按配置启用自碰撞及耦合 |
| 6 | [environment](./environment/README.md) | 水面、草木和地表，反馈冲量在下一作品帧应用 |

每组配置只创建显式列出的系统。可通过第二参数替换对应工厂，例如 `createTake(project, {rigid: myFactory})`。工厂接收配置，返回同步的 `step(frame)`、`snapshot()`、`restore(state)` 和可选的 `dispose()`。详细数据约定见 [core](./core/README.md)。Rapier 优先从当前安装包加载。仅为兼容旧版独立安装，找不到依赖时会再查显式指定的 `RIGID_HOME`。

## 可选验收工具

- 在可写目录设置 `MAP_DIST` 后，运行 `node cloth/standalone.mjs` 可生成独立工作台 `workbench.html`。可载入样本、对照预览、保存工程、撤销并重新打开。工作台录制另需 Chrome、Playwright 和 FFmpeg。
- 已备好 [演员样例材料](./actors/README.md) 时，运行 `node core/bench.mjs <仓库外全新目录> <含 take.json、14.asf 和 14_31.amc 的目录>`，再用 `node core/screen/generate.mjs <同一输出目录>` 生成可离线打开的 `review.html`。原版、修改、撤销使用同一作品帧率。部分其他专项脚本还需对应的本地素材和平台工具，历史 STATUS.md 中的路径仅记录当时的验证环境。
- 默认演示和工作台显示离线 CPU 代理结果。实际模型的蒙皮间距、引擎帧率、平台碰撞体重建和接入方的实时性能需在目标宿主复查。
