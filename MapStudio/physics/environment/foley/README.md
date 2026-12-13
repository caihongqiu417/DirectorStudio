# 环境拟音

`index.mjs` 把物理输入变成可重放的声音事件，不引用 DOM 或音频库。统一包的子路径是 `@director-studio/sdk/physics/environment/foley`。浏览器端 `StudioKit/foley-view.js` 负责合成与混音，不加载外部音频文件。

## 接入

```js
// 在地图 iframe 内导入两个模块后
const view = createFoleyView(stage, {createFoley, surface, seed: 347})
const unlock = () => { void view.unlock() }
stage.canvas.addEventListener('pointerdown', unlock)
// 每次物理更新调用
function update(dt, {actors, hits, events, weather, wind}) {
  return view.step(dt, {actors, hits, events, weather, wind})
}
// 这些设置可以由宿主保存到工程，再传给构造选项 rules
view.setRules({steps: 0.9, water: 1, materials: {fir: 'wood', frost: 'snow'}})
view.setVolume(0.74)
function pause(value) { view.setPaused(value) }
function restart() { view.reset() }
function leave() {
  stage.canvas.removeEventListener('pointerdown', unlock)
  view.dispose()
}
```

- 米、秒、Y 向上。角度为弧度，朝向零沿 +Z。玩家耳位在第一位角色脚下原点上方 1.48 米，左右跟随镜头。没有角色时使用相机位置。显式 `listener: {x,y,z,yaw}` 的 Y 是耳位。
- `surface(x,z)` 至少提供 `height` 和 `material`。数值 `water` 是水面世界高度，允许 0 和负值，空值表示无水。另支持 `{y}`、`{height}` 或 `{depth}`。草叶擦过取决于 `vegetation`，范围 0 到 1。飘雪降低风声，积雪与落叶地表由材质或规则指定。
- 角色使用稳定 `id`、`x,y,z`、`grounded` 和可选的 `yaw,vx,vy,vz,feet`。脚点按固定顺序提供世界坐标，可加 `grounded`。落脚事件可提供 `actorId,x,y,z,speed,strength,impactSpeed`，类型为 `step,jump,land,splash`。缺少事件时检测脚接地和实际位移。无足部数据时步长默认 0.6875 米，跑步会加长。落地前的竖直速度影响力度。
- 命中为 `{id,x,y,z,radius,strength}`，半径单位米，强度默认 1。连续帧同 ID 同位置只触发一次。风速向量单位米每秒，雨雪强度范围 0 到 1。
- `setRules` 支持部分更新。相对增益 `steps,water,brush,impacts,wind,rain` 在 0 到 2 之间。听距 `range` 默认 28 米，步长 `stepLength` 范围 0.2 到 2 米。遮挡强度 `occlusion` 在 0 到 1 之间。`materials` 会替换自定义映射，可映射到 soil、stone、wood、metal、gravel、grass、leaves、snow、sand、mud、cloth 或 water。未知材质采用土壤。
- `createFoley({surface,seed,rules,occluded})` 可独立使用。`step` 返回 `{cues,wind,rain,pan}`。每个 cue 包括类型、材质、坐标、振幅增益、左右声像、低通频率 Hz、音高比与变体编号。活跃角色最多 32 名，短音最多 24 路。发声时沿直线采样 5 处地形，视图可另用舞台的 sight 粗查障碍。可传 `occluded(ear,source)` 返回 0 到 1 覆盖 sight。声像和遮挡按起音时刻计算，未模拟声波绕射、房间混响或传播延迟。
- 仅在用户手势里调用 `unlock()`，返回是否成功的 Promise。音量 0 静音，暂停用 `setPaused(true)`，继续用 `setPaused(false)`。暂停时短音自然到期，风雨淡出。主循环停更 0.32 秒后也会淡出。重开时 `reset()` 清除所有声源与接触历史，保留规则和主音量。外部传入 `context` 与可选 `destination` 时，由宿主关闭音频上下文。

## 复现

从已装依赖、已构建 MapStudio/dist 的发布根目录运行。浏览器测试使用本机 Chrome，其他 Chromium 可由 STUDIO_BROWSER 指定。

```powershell
node --test MapStudio/physics/environment/foley/foley.test.mjs
node MapStudio/physics/environment/foley/check-browser.mjs ../../Unified/Foley
```

测试从空白地图创建并核对提案，在测试会话内应用，保存 walk.world.json 和 rules.json。Chrome iframe 接收真实点击，在线测量静音、暂停及停更。另用同一视图在 OfflineAudioContext 中按 60 Hz 输入、48 kHz 双声道输出 walk.wav，report.json 记录帧号、声源参数、分秒电平、遮挡对照与 128 次同帧冲击的压力测试。试听中每两秒依次经过石面、木板、沙、雪、落叶、草和浅水，14 秒起跳落，16 秒左侧冲击、17 秒右侧冲击，18 秒起风雨渐入，20.5 秒正前方冲击。雪和落叶由测试工程的规则分别映射 soil 和 bark。

## 设计参考

参考 [《风之旅人》的声音设计访谈](https://www.gamedeveloper.com/audio/the-sound-design-of-i-journey-i-)、[Ghost Recon Commander 的地材与脚步变化](https://www.gamedeveloper.com/audio/audio-challenges-in-a-quot-gamer-s-game-for-facebook-quot-) 与 [Turchet 的脚步合成研究](https://www.lucaturchet.it/PUBLIC_DOWNLOADS/publications/journals/Footstep_sounds_synthesis.pdf)。鞋跟与前掌分时激励，硬面使用衰减共振，砂雪和叶片使用不同密度的随机短脉冲，水面叠加上滑的气泡与散落水滴。每类声音按种子生成变体，合成算法与参数写在视图内。
