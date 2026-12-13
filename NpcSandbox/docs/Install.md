# 在现有项目中接入月桥

## 只播放已有作品

选择一种接入方式。播放器不需要推理服务、浏览器、配音工具或联网。保存的 `.npc.json` 和示例 `.take.json` 都是作品，含中文对白 PCM。只有剧情设定的 JSON 需要先编排和配音。

| 宿主 | 要复制的文件 | 最小验证 |
|---|---|---|
| 浏览器或 ESM | [sdk/stage.mjs](../sdk/stage.mjs) 和作品 | 导入 Stage，按下例交给音频时钟驱动 |
| Node.js | 整个 [sdk](../sdk) 或安装 npm 包 | 在解压目录运行 `node examples/engine.mjs` |
| Unity | [adapters/Unity](../adapters/Unity/README.md) 整个目录 | 从磁盘添加 package.json，按 FirstTake 示例将作品作为 TextAsset 传给 PlayJson |
| Unreal | [adapters/Unreal/NpcStage](../adapters/Unreal/NpcStage/README.md) 整个插件 | 复制到项目 Plugins，编译后为 Actor 添加 Npc Stage Component，调用 Play Project Take |

如使用自有角色，按 `actor` 和 `target` 绑定演员，按 `action` 和 `skill` 绑定动作或技能。宿主负责角色、镜头、导航与实际命中。作品内的预演结果可以用宿主回报替换，字段和坐标见 [SDK 协议](SDK.md)。Unity 的 SkillStudio 适配器只在宿主使用对应第三方编辑器时需要。

## 在独立 Node 工程试跑

从发布包中取 `npc-stage-0.1.0.tgz`，放到宿主项目根目录。需要 Node.js 22.16 或更高版本。npm 首次安装需能下载依赖或已有对应缓存。若只有源码，在包含 package.json 的 NpcSandbox 目录先执行 `npm pack`。无需将该包发布到公共仓库。

```powershell
npm install ./npc-stage-0.1.0.tgz
node node_modules/npc-stage/examples/engine.mjs
node node_modules/npc-stage/review/check-install.mjs
node node_modules/npc-stage/server.mjs
```

前两步可独立使用。第三步在临时端口验证 npm 入口、工作台资源和示例，完成后关闭服务。最后一步常驻工作台，在浏览器打开 [127.0.0.1:47972](http://127.0.0.1:47972/)。可以在启动前设置环境变量 `NPC_PORT`。包内依赖可以由宿主统一安装在上层 node_modules。

在宿主根目录保存 `play.mjs` 后运行 `node play.mjs`。这是只检查事件调度的例子，不会打开音频设备。游戏应在 start 中把声音排到音轨并保存起始时刻，每帧传入自该时刻起的**已播放秒数**。中断或结束时释放角色状态和声音。

```js
import { Stage } from 'npc-stage/stage'
import take from 'npc-stage/examples/eclipse.take.json' with { type: 'json' }

const stage = new Stage({
  start(work) { console.log(work.cast.map(p => p.name)) },
  cue(c, lateFrames) { console.log(c.frame, c.actor, c.target, c.skill || c.action, lateFrames) },
  stop() { console.log('已中断') },
  finish() { console.log('播放完毕') }
})
await stage.replace(async () => take)
for (let f = 0; f <= take.frames; f++) stage.tick(f / take.fps)
```

制作端可以从 `npc-stage` 导入 prepare、compile、revise 等，表演层可用 `npc-stage/sdk/performance.mjs` 等路径。纯播放只需 stage.mjs。只用 SDK 轻包时直接从相对路径导入，运行 `node review/check-standalone.mjs` 可验证双阵营事件、音轨长度及逐帧位置。

## 从源码运行工作台

在 NpcSandbox 目录执行 `npm ci` 和 `npm start`。使用近期 Chrome 或 Edge。已有作品可直接导入、改预演、改机位、保存与播放。缺少预渲染视频时使用 WebGL 重新缓存。未打包的可选样片不会出现在列表中。新剧情推理或重新配音需另装相应提供器，参阅 [生成环境](../README.md#生成环境)。外部项目不应依赖作者的 .local 配置。

从源码复核可运行 `npm test`。在安装生产依赖后执行 `python review/pack.py ../NpcSandbox.zip --sdk` 可导出工作台和轻包。完整包保留本地 Three.js 0.183.2 和 Mediabunny 1.66.7 的运行文件及许可，解压后可直接运行 `node server.mjs`。轻包不带工作台或浏览器依赖。

## 第三方材料

工作台使用 [Three.js](https://github.com/mrdoob/three.js/tree/r183)（MIT）和 [Mediabunny](https://github.com/Vanilagy/mediabunny/tree/v1.66.7)（MPL-2.0）。随包 LICENSE 位于各自的 node_modules 子目录。演员、服装及动作来源见 [海港演员](../app/humans/Harbor-CREDITS.md)、[山门衣装](../app/hero/CREDITS.md)、[KayKit](../app/cast/KayKit.txt) 和 [参考资料](References.md)。石面贴图来自 Rob Tuytel 的 [Poly Haven Rock 04](https://polyhaven.com/a/rock_04)。上游素材的条款仅覆盖相应素材。SDK 不附带模型权重。
