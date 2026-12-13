# 固定锚点的弯曲与摆动

一套接触几何可表达竖直草茎、侧伸的枝条、门口的软挂条等。取世界锚点和静止末端决定方向，改变弯曲分布、频率和阻尼决定手感。仅驱动环境外观。需要承重、传递约束反力、扭转、断裂或多个连杆关节时，应接入相应的刚体或柔体模拟。不要将同一物件的姿态交给两套系统同时驱动。

## 接线

```js
import {createSystem} from './MapStudio/physics/environment/index.mjs'
const system = createSystem({
  probes: [
    {id:'hand',actor:'lead',joint:'RightHand',radius:.06},
    {id:'carried',body:'basket',offset:[0,.12,0],radius:.15}
  ],
  flex: {elements:[
    {id:'rod',anchor:[.2,.7,.1],tip:[.2,1.32,.1],radius:.022,
      segments:5,curvature:.9,frequency:2.3,damping:.4,maxAngle:1.1},
    {id:'hanging',anchor:[-.2,1.82,.2],tip:[-.2,.8,.2],radius:.04,
      segments:1,curvature:0,frequency:.6,damping:.23,probes:['carried']}
  ]}
})
const {channels:{environment:{flex}}} = system.step({
  tick:0,dt:1/24,time:0,events:[],channels:{},
  actors:[{id:'lead',joints:{RightHand:[.16,1.2,.1]}}],
  bodies:[{id:'basket',position:[-.3,.75,.2],rotation:[0,0,0,1]}]
})
console.log(flex.elements.map(({id,tip,offset,contacts})=>({id,tip,offset,contacts})))
```

也可以独立导入 [createFlex](./flex.mjs)，传入上例的 flex 配置。调用 step({tick,dt},{probes})，每个探头提供唯一字符串 id、世界球心 position、半径 radius，可另给 velocity。已有轨迹按相邻球心差分，首次追踪只使用当前位置，若提供了速度则也用于初始重叠消解。丢失追踪会结束相应接触并清理历史。跳剪应重建实例或从检查点重算。snapshot 与 restore 兼容 JSON 往返，只支持同配置。

| 元素参数 | 含义与默认值 |
| --- | --- |
| id、anchor、tip | 唯一字符串与两个不同的三维世界点，右手 Y 向上，m |
| radius | 折线胶囊半径 0.025 m |
| segments | 等长段数，1 至 32，默认 4 |
| curvature | 无量纲，0 至 1，默认 0.75。0 为全段同角摆动，1 为从根到尖逐渐增大偏角 |
| frequency | 自由回弹固有频率，默认 2 Hz。若需要近似小角度末端单摆，可取 √(g/L)/(2π)，L 为摆长 |
| damping | 无量纲阻尼比，0 至 1，默认 0.35。1 为临界阻尼 |
| maxAngle | 末段相对静止方向的最大转角，默认 1.25 rad，取值大于 0 且不超过 π/2 |
| probes | 可选探头 ID 数组。缺省时允许所有追踪中的球参与 |

输出 flex.elements 中，points 是从根到尖的世界位置数组，anchor、tip 为当前两端。angle 是末段偏角大小，rotation 是静止轴到末段方向的最短旋转增量 xyzw，offset 是末端离开静止位置的距离 m。contacts 是最后子步发生接触的探头 ID，residual 为帧末最大剩余胶囊重叠量 m，undersampled 表示所需子步超过 512。flex.events 中的 flex.enter、flex.exit 记录 element、probe、tick 和帧间采样比例 alpha。多个子步可在同帧记录进入与退出。公共宿主已将事件并入帧事件流。

## 模型与适用范围

用静止方向的切平面上的一个二维偏角描述最低阶弯曲。每段偏角按其归一化段序和 curvature 加权，逐段旋转并保持原长。自由运动用阻尼振子的解析解。每帧先检查运动线段和锚点包围球，再按照固有频率、球心位移和接触半径细分。每个子步对球与变形折线求最近点，按接触间隙对两维偏角的导数修正重叠并约束闭合速度，迭代至多三次。速度和角度都有限幅。几何约束与回弹为单向近似，无刚体反冲，也没有材质破坏、风或独立高阶模态。

位于固定根部、两侧夹持、沿轴正对端点或超过角度上限时，可能没有可用的侧向自由度。检查 residual 再调整碰撞代理或改用完整求解。探头按子步插值，极薄的擦边接触可能漏检。undersampled 为真时请提高输入采样率。根部位置固定，移动锚点和伸缩杆不在本实现范围内。

## 复核

从仓库根目录运行。设置 FLEX_TAKES 时，应先按 [环境线说明](./README.md) 录制 original、bypass、undo 三份样片。若没有这些样片，省略该变量可单独跑七项数值测试。

```powershell
$env:FLEX_TAKES='C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/environment'
$env:MAP_DIST=Join-Path $env:FLEX_TAKES 'flex'
New-Item -ItemType Directory -Force -Path $env:MAP_DIST | Out-Null
$env:TEMP=$env:MAP_DIST
$env:TMP=$env:MAP_DIST
$env:NODE_DISABLE_COMPILE_CACHE='1'
$env:PYTHONDONTWRITEBYTECODE='1'
$env:UV_THREADPOOL_SIZE='1'
node --test --test-concurrency=1 MapStudio/physics/environment/flex.test.mjs
```

实测 8 项通过。包含按压停留、回弹和重入、单帧穿过、换位、镜像与尺寸翻倍、探头顺序、丢失追踪、根部重叠、快照回退与无效输入。1 m 竖杆在 F15–34 的末端横向位移约 118 mm，松开后 F42 反向越过静止位置约 41 mm，F119 位移低于 1 μm。

另将两位演员和一球的已录制世界轨迹交给 core.createTimeline，每版 288 帧，24 fps，三版各做六次检查点回退。原版在 F30 和 F248 两次触碰悬挂条，F253 峰偏移 0.5721 m。横移绕开后没有触碰。独立运动的球在 F46–48 触及横向枝条，峰偏移 0.2161 m，三版逐帧一致。撤销和原版完整输出一致。测试结果在审片目录 flex/tests.txt 与 flex/flex-takes.json。以上是轨迹与胶囊的验收，未测最终蒙皮或光照。

## 资料与许可

- Crytek 的 [CRYENGINE Touch Bending](https://www.cryengine.com/docs/static/engines/cryengine-3/categories/1114113/pages/1310750) 将碰撞响应附着在局部枝条控制点上。Tiago Sousa 的 [Crysis 植被章节](https://developer.nvidia.com/gpugems/gpugems3/part-iii-rendering/chapter-16-vegetation-procedural-animation-and-shading-crysis) 进一步区分主弯曲与叶片细节。这里仅借鉴分层和方向、强度参数。
- Epic 的 [Spring Controller](https://dev.epicgames.com/documentation/en-us/unreal-engine/spring-controller?application_version=4.27) 提供阻尼、位移上限和不连续运动处理的工程参考。
- Macklin 等人的 [Small Steps in Physics Simulation](https://mmacklin.com/smallsteps.pdf) 提供子步求解思路。此处使用解析振子和单向角约束，没有实现整套 XPBD。
- 对照 [PositionBasedDynamics 的点线距离约束](https://github.com/InteractiveComputerGraphics/PositionBasedDynamics/blob/master/PositionBasedDynamics/PositionBasedDynamics.cpp)，仓库为 [MIT](https://github.com/InteractiveComputerGraphics/PositionBasedDynamics/blob/master/LICENSE)。本模块独立编写，未移植该仓库代码。商业文档及论文版权归对应权利人，仅作技术参考，无第三方模型、贴图或游戏资产。
