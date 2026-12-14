# 贴坡行走时试调膝盖

演员被箱子挡住时，受力后的小腿刚体会偏离目标。即使胶囊已经停住，按原骨架画出的人仍会伸进箱子。这里有两项可分别试看的改动。

1. **重算镜头**。读取上一轮 `feedback` 的真实运动箱体。固定演员每帧的髋、踝、脚尖，只让膝盖绕髋踝连线转动。重新计算大腿、小腿世界旋转，生成可编辑的 `cine/take@1`。脚掌和小腿会重新推箱，箱子和水的反应可能变化。
2. **可选画面修正**。在前一项重算完成后，按新箱轨和真实冲量再估计显示用的膝盖位置。播放时临时叠加，关闭即恢复。请保持这份数据在工程之外，避免再次改变物理反馈。

两项都保留初始箱体位置、形状、质量、刚体驱动配置及地形。验证器按实际方向和箱体尺寸计算整条腿段到盒面的最小有符号距离，负数表示穿入。数值基于骨架的连续半径包络和已求解的碰撞体。没有测量人物蒙皮或鞋服表面，也没有连续检测两个作品帧之间的几何。

## 接入

`index.mjs` 可在浏览器和 Node 中使用，依赖项目已有的向量、旋转和有向盒距离函数。下面从已完成贴坡、脚掌驱动及力矩分配的 `source` 生成一份预案。调用者传演员和箱子编号，原始关节、碰撞体位置和半径以世界米表示。

```js
import {createSession, createTake} from '../../../index.mjs'
import {extract, planPlacement, motionCandidate, displayFrame} from './index.mjs'

function plan(project, id, boxId, extra = {}) {
  const proxies = project.systems.rigid.proxies
  const radii = Object.fromEntries(['Left', 'Right'].map(side => [
    side, proxies.find(p => p.actor === id && p.joint === side + 'Shin').radius
  ]))
  const opts = {id, boxId, radii, fps:project.fps, ...extra}
  const timeline = createTake(project)
  try {
    const rows = Array.from({length:timeline.length}, (_, t) => extract(timeline.at(t), opts))
    return planPlacement(rows, opts)
  } finally {
    timeline.dispose()
  }
}

const session = createSession(source)
const initial = plan(source, id, boxId)
const offer = session.propose(motionCandidate(source, initial, 0.5))
// 先完整重放，比较原版、半量和全量。仅由导演确认触发 session.approve(offer.id)。
// 撤销先看 session.undo() 的预案，再确认。未采用的预案可 session.discard(offer.id)。
const layer = plan(offer.project, id, boxId, {contactSlackMM:0.5, maxShiftMM:19})
const preview = createTake(offer.project)
try {
  const frame = preview.at(tick)
  draw(displayFrame(frame, enabled ? layer : null))
} finally {
  preview.dispose()
}
```

要先取得从第 0 帧开始的完整连续序列。每条腿的膝盖在保持两段骨长的圆上搜索，默认正负 18 度，步距 0.5 度，最大变化 32 毫米。只有发生相交的时段及前后各 0.25 秒开启搜索。沿时间选择一组总偏移小、接触误差小且移动平滑的解。每次搜索限制校正量的变化速度为每秒 0.24 米。这个限速针对一次搜索，两次相加的实际变化另计。画面修正额外限制膝盖偏移至 19 毫米。实际受力帧允许新增正间隙至多 0.5 毫米，包含发生碰撞且同一帧内已分离的时段。若已自然离开箱面，保留原有分离距离。

使用与当前演员相符的 `Left/Right` 两腿和 `Thigh/Shin/Foot/Toes` 世界骨点。小腿刚体沿本地正 Y 从膝指向踝，中心位于骨段中点。脚已经贴地，播放中不再由其他系统改写腿骨。仅处理一位演员和一件单盒道具。若另接物理后端，可直接给 `planPlacement` 传入与 `extract` 相同的纯数据。每帧包含 `tick`、`box` 的中心、四元数和全尺寸，以及 `legs` 双侧的 `hip/knee/ankle/actualKnee/actualAnkle`、帧内冲量 `impulse` 和帧末接触标志 `touch`。四元数按 xyzw 排列。完全伸直时圆半径为零，脚保持不动就无法靠摆膝消除全部穿入。

只要改走位、改道具或改物理参数，就丢弃旧的两份轨道并完整重算。工作台换位会从 `metadata.levelWalk` 重新贴坡，去掉旧膝盖调整。导入已经调膝的镜头后若只挪道具，先通过工作台走位操作以零偏移从原步态重建，再重新分析。不要在原来调过的膝轨上反复施加。渲染前会校验箱体、腿骨及小腿受力状态，无法单凭这一帧检查整个工程是否过期。

## 实测与取舍

三条路线从同一工程换位，24 帧每秒，刚体 192 Hz，每段 124 帧。以下距离均为毫米，箭头左侧为上一轮 `feedback`，右侧为重算工程。表中显示修正一列仅在画面层生效。

| 走位 | 膝盖调整 | 小腿最大入箱 | 显示修正后小腿入箱 | 脚掌最大入箱 | 支撑脚跟最大漂移 | 箱子水平净位移 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| X +8、Z +69 厘米 | 100% | 23.63 → 4.47 | 4.17 | 0.36 → 2.74 | 0.83 → 1.02 | 187.91 → 127.23 |
| Z +75 厘米 | 50% | 23.30 → 16.05 | 4.41 | 11.01 → 11.01 | 0.46 → 0.46 | 697.84 → 678.51 |
| 原位穿过门帘 | 0% | 0 → 0 | 0 | 0 → 0 | 0.34 → 0.34 | 67.08 → 67.08 |

- 第一条路线的第 7 帧从 23.63 降至 4.18。入箱峰值移到第 8 帧。画面修正后，第 26 帧腿已伸直，仍有 4.17 穿入。脚掌问题略增，最大跟随误差从 1.87 增至 3.52。
- 第二条路线全量调整后箱子改变方向，最大穿入升至 38.92，同帧箱心偏移达 116.71，已拒绝。半量方案下第 36 帧仍有 16.05，画面修正后该帧为 2.52，峰值移到第 35 帧。第 8 帧脚掌仍穿入 11.01。两条路线重算后真实小腿胶囊最大入箱都约 0.002，动画膝端最大误差分别仍有 5.17 和 17.32。
- 两条推箱路线的受力帧数分别从 15 到 11 和从 23 到 22。同帧箱心最大偏移分别为 62.44 和 30.07。箱子触水帧从 117 到 117、109 到 111。逐帧水波峰值最大差分别 0.040 和 0.011。三路演员均涉水 124 帧。门的角度和布帘顶点逐帧摘要一致。原走位在第 13 到 15 帧碰门，共 21 帧碰布。
- 三条路线重算后支撑脚尖水平漂移分别为 1.30、0.72、0.28。支撑骨点与原地形高差和水平漂移保持不变。实际刚体脚跟对地高差保留在报告 `stance.heelGap`，脚尖见 `stance.toeGap`。第一条路线最大脚尖离地仍有 1.86。
- 显示修正后，在受力且帧末仍接触时两条路线的最大间隙分别为 0.453、0.460。叠加后相对上一轮原动作的膝盖校正量相邻帧变化达 12.93、14.54，踝部局部转角增量变化达 1.77、1.99 度。原有脚掌误差仍在。此层只供审片。

`run.mjs` 比较原轨、全量、半量。小腿相交加重、脚掌相交增幅超过 3 毫米、承重脚跟漂移增幅超过 1 毫米、同帧箱心偏移超过 10 厘米、推箱有无改变，或门、布轨迹和演员触水帧数变化都会拒绝。门和布以轨迹摘要比较。这些是本试验的筛选条件。应以导演复看决定是否接受。不要使用初步分析生成的 `*-display.json` 直接播放，第二条路线会出现受力时悬空 12.08 毫米。

## 复现

在 `MapStudio/physics` 执行。设置 `WALK_OUTPUT` 为已存在的独立输出目录，`WALK_FEEDBACK` 为上一轮 `feedback/run.mjs` 全部三路通过的目录。每次运行打印一个新目录，将其作为后续示例中的 `$run`、`$sync` 或 `$movie`。单测用合成镜像箱角和完全伸直的腿，无需工程素材。

```powershell
$env:TEMP = $env:TMP = $env:WALK_OUTPUT
node --test --test-concurrency=1 core/grade/placement/placement.test.mjs
node core/grade/placement/run.mjs "$env:WALK_OUTPUT" "$env:WALK_FEEDBACK"
node core/grade/placement/reblock.mjs "$env:WALK_FEEDBACK" "$run"
node core/grade/placement/sync.mjs "$env:WALK_FEEDBACK" "$run"
node core/grade/placement/movie.mjs "$env:WALK_FEEDBACK" "$run"
./core/grade/placement/play.ps1 "$movie"
node core/grade/placement/movie.mjs "$env:WALK_FEEDBACK" "$run" "$sync"
./core/grade/placement/play.ps1 "$movie"
```

`run-*/report.json` 记录全部方案和拒绝原因。通过的镜头是 `*-placement.take.json`。逐帧 `*.trace.json` 记录小腿、脚掌、地面、箱子、门布水和冲量。重开后重新求解，对照全部帧摘要，再检查回拖、确认、撤销及重做预案。工作台实际三次互换走位后，箱子接触帧和净位移、门布、涉水统计、小腿入箱均回到对应上一轮结果。第一组换位骨点有小于 10⁻¹² 毫米的浮点差，完整帧摘要不同，另两组完全一致。见 `reblock-*/report.json`。

`sync-*/` 下每份 `*-sync.json` 对应相同编号的重算工程。用 `displayFrame` 读取，关闭时传 `null`。视频脚本在 Windows 使用已有的 Python、Pillow、微软雅黑及 FFmpeg。两次分别比较重算和显示修正，输出 `movie-*/view.mp4`、`check.png`、`realtime.txt` 和 `framehash.txt`。上方固定全身机位，下方反面机位跟随同一条腿。两片均在 CPU 离线生成，24 帧每秒，各 372 帧、15.5 秒，原速解码无重复、无掉帧。完整重算和审查需要缓存，不承诺交互求解帧率。
