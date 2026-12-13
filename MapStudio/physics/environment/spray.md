# 由接触驱动的飞溅、扬尘与碎屑

[环境入口](./index.mjs) 接收可选的 `config.spray`。无此配置时不开启粒子。传入空对象，默认对 water、soil、grass 依次使用 droplet、dust、debris。若显式传入材料清单，只处理列出的表面。同一种地表可替换任意预设。预设只给趋势与数值初值，生成过程不按游戏名、物件名或骨骼名判断。

```js
import {createSystem} from './index.mjs'
const scene = createSystem({
  surfaces: [{id:'bed',kind:'soil',bounds:[-1,-1,1,1],cell:.025}],
  probes: [{id:'tip',body:'tool',radius:.08,load:140}],
  spray: {seed:37,maxParticles:256,wind:[.3,0,0],
    materials:[{surface:'bed',type:'dust',trail:17,life:1.3}]}
})
for (const [tick,y] of [0.24,0.08,0.08,0.25].entries()) {
  const frame = {tick,dt:1/24,time:tick/24,actors:[],events:[],
    bodies:[{id:'tool',position:[0,y,0],rotation:[0,0,0,1]}]}
  console.log(scene.step(frame).channels.environment.spray)
}
```

## 输入、输出与计算范围

独立入口 `createSpray(options)` 返回同步的 `step(frame,environment)`、`snapshot()`、`restore(state)`。环境入口会传递当帧的 contacts、surfaces、边界 events 及探头世界速度 velocities。独立回放可把既有 ndjson 的 edges 作为 events。缺少 velocities 时，优先用相邻接触点估算，首接触改用相邻演员关节或道具原点。独立回放时，旋转偏置探头的首触速度需宿主提供。

- 建立接触时用向下速度与切向速度触发一次粒子。保持期间按水平轨迹长度累计粒子数，停留时停止新增。离开时可用向上速度再带起水滴。使用边界时间 alpha 定位帧内发射和剩余模拟时间。端点都在外面的一帧穿过也能发射。初始静止、追踪丢失与恢复均不人为补速度。
- `particles` 中每粒含稳定 id、type、probe、surface、世界 position 与 velocity、radius、age、life 及 opacity。每帧 `emitted` 统计新增粒子，`dropped` 统计超预算而丢弃的请求。落回发射基面或者超龄的粒子立即移除。极短命粒子可能在同一帧发射和消失。快照含存活粒子、轨迹历史和不足一粒的移动累计量。随机序列按种子、帧、探头和表面生成。
- 位置为右手 Y 向上的米，速度单位 m/s。粒子受重力与相对恒风的线性阻力，位置和速度按解析解更新。发射量、抛射角和材质响应是表现近似。没有液体破碎或粉尘浓度求解，没有回写演员、刚体、波面或地表。粒子按出生处的水平面回落判死，无场景网格碰撞、遮挡或渲染逻辑。

| 参数 | 含义 |
|---|---|
| seed、maxParticles | 整数种子与存活上限，默认 37 和 256。零预算可停用，最高 65536。 |
| gravity、wind、maxSpeed | 正的向下加速度 m/s²、风速三元组 m/s、驱动速度上限 m/s。默认 9.81、零、6。 |
| surface、type | 材质绑定的稳定表面 ID 和初始参数集。 |
| minSpeed、impact、trail、release | 最小驱动速度 m/s、每 m/s 触发的粒子数、每米拖迹粒子数、离开时的发射系数。 |
| spread、radius、life | 起点散布半径 m、粒径半径基准 m、寿命基准 s，后两项带有确定性随机变化。 |
| launch、inherit、gravityScale、drag | 驱动速度为 1 m/s 时的上抛速度基准 m/s，随速度平方根变化。其余依次是无量纲切向速度继承率、重力倍率、线性阻力率 s⁻¹。 |

## 实测与复现

```powershell
$env:MAP_DIST='C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/environment/spray'
$env:TEMP=$env:MAP_DIST
$env:TMP=$env:MAP_DIST
$env:NODE_DISABLE_COMPILE_CACHE='1'
$env:PYTHONDONTWRITEBYTECODE='1'
$env:UV_THREADPOOL_SIZE='1'
New-Item -ItemType Directory -Force -Path $env:MAP_DIST | Out-Null
node --test --test-concurrency=1 MapStudio/physics/environment/spray.test.mjs
$env:SPRAY_TAKES=Split-Path -Parent $env:MAP_DIST
node --test --test-concurrency=1 MapStudio/physics/environment/spray.test.mjs
```

首次运行 7 项，第二次额外读取 [环境样片](./README.md) 的 original、bypass、undo 三份 ndjson。实测 8 项通过。速度测试以 1 m/s 移动 1 秒，在 24、60、144 Hz 三种采样率下都产生 17 粒拖迹。接入测试让刚体原点静止，仅改变旋转，偏置端首次接触就能喷溅，撤销换向后可逐项复现。

| 24 fps，288 帧 | 双脚水滴 | 浮球水滴 | 扬尘 | 碎屑 | 总发射 | 存活峰值 | 超额丢弃 |
|---|---:|---:|---:|---:|---:|---:|---:|
| 原版 | 309 | 31 | 23 | 73 | 436 | 66 | 0 |
| 绕行 | 0 | 31 | 23 | 73 | 127 | 33 | 0 |
| 撤销 | 309 | 31 | 23 | 73 | 436 | 66 | 0 |

各类计数采用帧末仍存活的当帧新粒子，样片中它们的和等于总发射。离线回放报告在审片目录的 spray/summary.json，原版与撤销全部粒子输出 SHA-256 同为 `3694e089d55f5718ecb0cc6aa62fe2acf9f2e44502172128802729bdf0a5cd09`。这组统计来自已录轨迹的粒子通道重算，旧版 MP4 未包含该通道。

## 技术资料与许可

- [Guerrilla 团队的 Killzone: Shadow Fall 技术复盘，第 67 至 68 页](https://www.guerrilla-games.com/media/News/Files/Valient_Killzone_Shadow_Fall_Demo_Postmortem.pdf#page=67) 讨论命中触发、受力和粒子任务。这里使用接触边界事件、恒风和存活数量预算。
- [Epic 的 Niagara Footprints](https://dev.epicgames.com/community/learning/tutorials/BWrk/unreal-engine-niagara-examples-pack-footprints) 讲解按物理材料选择反馈及传递脚步命中信息。这里直接使用片场轨迹与环境接触数据。
- [Reeves 1983 年粒子系统论文](https://graphics.stanford.edu/courses/cs448-01-spring/papers/reeves.pdf) 讨论随时间生成、运动与消失的粒子。[Godot 的 CPU 粒子实现](https://github.com/godotengine/godot/blob/master/scene/3d/cpu_particles_3d.cpp) 提供寿命和重力接口参考，代码为 [MIT](https://github.com/godotengine/godot/blob/master/LICENSE.txt)。
- 论文、演讲和文档版权归各权利人。仅查阅和链接技术资料。这里独立编写代码，无第三方代码、商业游戏资源、模型或运行时依赖。
