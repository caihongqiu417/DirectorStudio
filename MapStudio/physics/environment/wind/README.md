# 风场和飘落物

同一帧的落叶、轻纱、扬尘和环境受力都可以查同一个世界坐标风速。宿主只推进一次时钟，采样不消耗随机数，也不依赖相机或绘制顺序。

## 引擎接入

安装统一 SDK 后从 `@director-studio/sdk/physics/environment/wind` 导入。直接在本目录使用源码时改为 `./index.mjs`。坐标用米，Y 向上，速度用米每秒，时间用秒。

```js
import { createWind } from '@director-studio/sdk/physics/environment/wind'

const wind = createWind({
  surface: (x, z) => ({ height: .08 * z }),
  obstacles: [{ center: [0, 0], half: [.22, 2], yaw: 0, low: 0, high: 3 }],
  seed: 347, wind: [4, 0], gust: .75
})
const actor = { id: 'walker', x: -2, y: 0, z: 0 }
for (let i = 0; i < 60; i++) {
  actor.z += .025
  actor.y = wind.floor(actor.x, actor.z)
  wind.step(1 / 60, { actors: [actor] })
}
console.log(wind.sample(-1, 1, 0), wind.sample(1, 1, 0))
const save = JSON.stringify(wind.snapshot())
wind.restore(JSON.parse(save))
```

- 地图 SDK 的 `map.compile(world)` 结果可直接传作 `surface`，默认使用其中的 `obstacles`。单独传 `site.ground` 时，另传 `obstacles: site.obstacles`。自定义回调 `surface(x,z)` 返回地面高度或 `{height,water}`。水面可填数值或 `{y}`。地形网格 `spacing` 默认 0.8 米，范围 0.1 至 5 米。较窄的水道和台阶可降低间距。
- 地图障碍采用编译器的 `center:[x,z], half:[hx,hz], low, high, yaw`，其中朝向用度。圆形设 `round:true`，半径取 `half[0]`。也可传 `{x,y,z,size:[宽,高,深],yaw}`，此时位置指中心，朝向用弧度。`windBlock` 为 0 到 1 的挡风系数。地形重绘后调用 `invalidate()`，障碍变动后传 `invalidate(newObstacles)`。更换整个地形对象时重建风场。
- `step(dt,{wind:[vx,vz],gust,actors})` 返回 `{time,wind,gust,wakes}`。省略风向或阵风强度时沿用上次值。`gust` 范围 0 至 2，设为 0 便于观测坡面、遮挡。建议固定 1/60 秒。每步传入脚底世界位置和稳定的角色 ID，首步可补 `vx,vz`。后续按实际位移估速，超过 16 米每秒视为瞬移。尾流保留至多 64 个采样点，1.32 秒内消退。
- `sample(x,y,z)` 返回风速 `{x,y,z}` 和局部尾流强度 `stir`。环境力模块可用 `createField({windAt:wind.sample})`。`floor(x,z)` 取地面和水面的较高者，`floor(x,z,true)` 再计入障碍顶部，供降水拦截使用。`waterCover(x,z)` 返回 0 至 1 的地表水面覆盖估计，用来抑制水面扬尘。
- `snapshot()` 与 `restore(state)` 保存并还原风场时间、风速、阵风平移量、尾流与上一帧角色位置。宿主应保留相同种子、网格和地形输入。`reset()` 回到初始风场。快照不含粒子和渲染网格，重放视图时从头按同一时间序列和镜头推进。

## 三维视图

`StudioKit/wind-view.js` 位于工作台源码内。以下代码从该目录调用。宿主提供 Three.js、场景和相机，管理画面渲染与最终销毁。

```js
import { createWindView } from './wind-view.js'

const view = createWindView(stage, { wind, density: 1, seed: 347 })
function frame(dt, player, npcs, weather, ribbonAnchor) {
  wind.step(dt, { actors: [player, ...npcs] })
  return view.draw(dt, { player, actors: npcs, weather, ribbonAnchor })
}
// 场景重播时同时执行 wind.reset() 和 view.reset()
// 场景卸载时执行 view.dispose()
```

`stage` 需要 `{THREE,scene,camera}`。已在物理循环推进风场时，渲染循环只调用 `draw`。角色、观察中心和可选轻纱挂点都传世界坐标 `{x,y,z}`。无挂点时隐藏轻纱。`weather` 支持 `clear`、`wind`、`rain`、`snow`，也可传 `{rain,snow,dust,leaves}`，强度为 0 至 1。天气调节表现密度，实际风速由 `step` 控制。默认密度下，上限分别为 420 道雨丝、280 片雪、84 团尘和 90 片叶，`draw` 返回各层的实例数。尘土默认随人物尾流增加，在雨雪中减少。

## 边界与复核

本模块以多尺度平流、坡面切向投影和障碍后的平滑衰减近似局部气流。主要用于实时表现与游戏受力，未经流体工程标定。挡风体取最高衰减，无法还原复杂室内气压和通风孔。雨雪按顶部高度近似拦截，叶片和轻纱不做完整刚体碰撞。轻纱是长度受约束的 11 点链，正式服装可另接布料求解器。镜头附近的粒子使用确定性种子和局部循环池，适合近景表现。

在工程根目录安装地图与物理模块依赖后运行

```sh
node --test MapStudio/physics/environment/wind/wind.test.mjs MapStudio/physics/environment/wind/view.test.mjs
```

已安装 Chrome 的开发环境还可运行 `node MapStudio/physics/environment/wind/web-smoke.mjs`。脚本用无头浏览器在 640 × 360 下检查三种天气的 WebGL 绘制和控制台错误。可选传入已存在的输出目录以保留三张检查图，文件名分别为 `wind.png`、`rain.png`、`snow.png`。

用同一机位先看顺风，反转风向复查墙后减速区是否换边。再把风速设为零，让人物通过已落地的叶片，观察尾流何时消退。坡地、水面、遮挡旋转、地图和视口坐标、存档、恢复与绘制资源释放均有独立断言。

## 技术参考

共享风向与角色对粒子的局部影响参考 [Sucker Punch 的特效开发记录](https://blog.playstation.com/2021/01/12/how-stunning-visual-effects-bring-ghost-of-tsushima-to-life/) 和 [GDC 风场演讲](https://www.gdcvault.com/play/1027350/Blowing-from-the-West-Simulating)。空间变化与多频率响应可对照 [GPU Gems 3 第六章](https://developer.nvidia.com/gpugems/gpugems3/part-i-geometry/chapter-6-gpu-generated-procedural-wind-animations-trees)。本实现采用 JavaScript 在 CPU 采样，以 Three.js 实例批次绘制。
