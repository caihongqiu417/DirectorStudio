# 锁定推箱轨迹时，小腿还能否避开箱子

这是一组离线反例和一个几何否决器。没有写入工程，没有改质量、受力、碰撞形状或运动参数，四组调骨都没有通过。输出用于查看受力体与骨架的差异，不能当作批准的镜头或新物理缓存。

## 复跑

从 `MapStudio/physics` 运行。设置 `CINE_CORE` 指向独立实验根目录。输入目录应有原工程 `original.take.json` 和保存其 `signature` 的 `report.json`。摘要为解析后再用 JSON.stringify 序列化得到的 UTF-8 内容的 SHA-256。可在命令末尾追加演员编号及独立动态箱体编号。命令会重开工程、重算原片两次，再另建随机目录，绝不覆盖历史文件。

```powershell
$inputDir = Join-Path $env:CINE_CORE 'grade/portguard/run-89PjCr'
$outputDir = Join-Path $env:CINE_CORE 'grade/feedback/chain'
New-Item -ItemType Directory -Path $outputDir -Force | Out-Null
$env:TEMP = $outputDir
$env:TMP = $outputDir
node --test --test-concurrency=1 core/grade/feedback/chain/chain.test.mjs
node --v8-pool-size=1 core/grade/feedback/chain/run.mjs $inputDir $outputDir
```

同一 SDK 可直接在导出排练骨架前调用。输入必须已贴坡、含支撑窗、双脚球和真实小腿刚体，箱体为单个有向盒。距离为米，Y 向上，旋转顺序 XYZW。测试中的时间参数为作品帧数，换帧率需要重新评估时间窗。

```js
import {sampleRig} from './core/grade/feedback/chain/sample.mjs'
import {fitRig} from './core/grade/feedback/chain/fit.mjs'
import {barriers} from './core/grade/feedback/chain/bound.mjs'
import {createTake} from './index.mjs'

const raw = await sampleRig(take, {signature: savedSHA256, id, boxId}, createTake)
const proof = barriers(raw, {hipMM: 50, ankleMM: 5})
const preview = fitRig(raw, {limit: 0, padding: 5})
const joints = preview.frames.map(f => f.joints)
```

`proof.blocked` 中有记录就可否决此预算下的方案。空列表只说明没有得到必穿证明。每条记录的 `fraction` 从踝向膝量。`preview` 是独立的世界关节点序列。停止预览时取回 `raw.frames` 即可。没有把旧旋转、被动接触或肢体绑定冒充新动画，调用者要用新关节点重建朝向。只有显式传入第三参数原工程的 `fitRig(raw, opts, take)` 会进行换脚试验。

## 为什么窄范围调骨无法解决

每帧在原动画中取踝 A、膝 K、髋 H 和上下两段骨长 U、L。允许踝动 e、髋动 h。将全腿按新踝偏移反向平移，修正后膝点必在以 A 为中心、半径 L 的球上，且与 H 的距离不超过 U+h+e。对应单位方向 v 与髋踝轴 u 满足

```text
d = |H - A|, u = (H - A)/d
c = clamp((d² + L² - (U+h+e)²)/(2 d L), -1, 1)
u · v >= c
```

对于箱体任意外法向 n，记 s = n · u。球冠上 n · v 的最大值在 s ≥ c 时为 1，否则是 s c + √((1−s²)(1−c²))。所以从踝到膝占比 t 的任意轴点，沿 n 方向相对 A 最多移动 e + t L max(n · v)。把这个上界逐一从 A 到六个面的朝内距离中减去。若在某个 t 六个余量全正，所有定长解的相应轴点都会在箱内。取六条直线的最小值，再枚举端点与交点求最大下界。推导没有使用小腿半径，也没有限制膝盖转角。它证明的是骨轴必穿，不能直接当作蒙皮深度。

## 同一原片的结果

实测数据在 `grade/feedback/chain/chain-5zBzld/report.json`，工程摘要为 `79da7ebeefcbb1a2c6f905cb41857be765f9085fc9d6a4a5c071acfcc900e371`。帧号从 0 起，原片共 124 帧，24 fps，刚体 192 Hz。原轨两次重算一致。箱子 X、Z 位移分别为 −407.305、+450.586 毫米，水平净位移 607.392 毫米，演员与箱接触冲量标量合计 208.946 N·s。所有调骨文件读回后逐帧比对箱位、旋转、接触、受力小腿和原腿数据，摘要一致。

| 髋允许位移 mm | 踝允许位移 mm | 必穿腿帧数量 | 最强骨轴下界 mm | 帧 |
|---:|---:|---:|---:|---:|
| 0 | 0 | 11 | 79.152 | 83 |
| 30 | 5 | 9 | 34.491 | 83 |
| 50 | 5 | 7 | 23.307 | 81 |
| 80 | 5 | 5 | 9.232 | 81 |
| 100 | 5 | 1 | 0.775 | 81 |
| 120 | 5 | 0 | 无结论 | — |

受力小腿的两端由解算后的中心和旋转还原。原片膝端对关节最大偏差 222.336 毫米，踝端在 F78 偏 303.034 毫米，独立脚跟球全片只偏 3.012 毫米。分别追随碰撞体会把腿拆开。`fit.mjs` 在定长双骨圆上找膝点，联合考虑真实末端误差、箱体、相邻帧变化和另一条腿。`plant.mjs` 仅做越界对照，根据受力小腿末端的最大水平偏移选择附近承重窗，重采原地形、锁住整个承重期，再对相邻摆动做渐变。

| 文件 | 方法 | 受力期膝端最大偏差 mm | 结果 |
|---|---|---:|---|
| raw.json | 原片 | 222.336 | F78 动画脚踝和受力小腿末端严重脱节 |
| pinned.json | 固定髋和脚，仅调膝 | 146.892 | 骨轴仍必穿，未另测该版整面 |
| frames.json | 保留原脚印，允许上身随髋移动 | 159.460 | 整面 F83 右小腿仍入 89.836 mm，右手恶化至 41.394 mm |
| replant.json | 改落脚点约 276 mm | 258.230 | 整面仍有 5 帧穿入，F74 为 14.441 mm，子步峰值 16.379 mm |
| wide.json | 更早侧向摆动并换落脚点 | 267.455 | 箱体相交消失，但新增双腿冲突，推力失去视觉接触依据 |

宽步版右脚落点相对原版 X +261.823、Z −106.493 毫米，支撑期间脚跟及脚尖水平漂移小于 0.001 毫米，脚跟球偏差却增至 283.089 毫米。所有版本全身骨段逐帧相对原骨长变化、支撑高度误差均小于 0.001 毫米。沿鞋底每次取九点，最高穿地读数 0.244 毫米，与原片一样。宽步版骨架修正量最大帧间变化 76.309 毫米。手腿代理全片无交叠。指标 `shin`、`thigh`、`hand` 用排练演员的近似包络筛查，不代表蒙皮实测。手掌检查延伸至腕后前臂长度的 37%。这组包络只适合当前排练比例，其他演员需换碰撞轮廓和复测。

独立整面复核位于 `core/project/feedbackcheck/` 下的私有实验输出，原片、固定脚印、改脚和宽步分别为 `check-5y9607gp`、`check-vd1yvrvy`、`check-5tw7lior`、`check-iw68bv5z`。本次重新导出的四组 frames 数组与其输入逐项完全一致。宽步版按原刚体子步箱轨和排练骨架局部旋转插值复核 985 个样本，全身到箱最小间隙为 F74.625 的 2.926 毫米。F84 左小腿离箱 274.836 毫米，左小腿该帧仍有 2.6714 N·s 原冲量。168 条有冲量的子步记录中，同侧腿在子步两端与箱子都分离，采样端点不能证明子步内部处处无接触。另见 `legs-w5fvrdo9` 和 `arms-jj7uyte1`，F70.875 和 F71.75 至 F72.75 新增双鞋表面交线，双小腿也有新增交线，手臂与腿无交线。

本轮只做同帧几何可行性和已解算反馈的对照。未运行播放器，未重新求解新脚步的水、布或其他道具。要得到有效推箱表演，必须让改变后的步态和手臂进入物理求解，再核对实际首次接触、方向和冲量。不能把锁定旧箱轨的调骨流当成新受力动作。
