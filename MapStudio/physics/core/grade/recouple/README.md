# 重新求解演员、地面和箱子

本目录提供离线试算、可重开的镜头及独立核验入口。所有副本均为预览，保留原工程。适用于已贴坡的单人连续走路，有可读地面三角形、承重窗、双脚复合球、小腿胶囊、单一动态长方体和完整排练骨架。仍有厘米量级的穿箱和原造型的髋端交线，不能自动替换成片。

## 本轮选择

[上一轮几何下界](../feedback/chain/README.md) 说明，保持原箱轨时只改膝盖无法解决穿箱。这里从原工程求出首次真实推箱的小腿和方向，调整双脚及髋膝后重新求解。源场景、道具位置和形状、质量、演员驱动、铰链、布、水、事件和物理步长全部保持原值。每次从片头开始，脚掌和小腿真实参与推箱。没有附加冲量，也没有在物理求解后再换骨架。

- [已有转膝和推箱测量](../push/README.md) 提供触箱侧、相对方位和逐帧箱轨对照。[坡面走位](../edit.mjs) 从保留的平底步态重采地形。
- `pose.mjs` 分开调整双脚横向距离和触箱脚摆动。根据地面法线、脚跟和脚尖半径拟合足底，限制髋高令两腿均可达。膝点在定长双骨的交圆上旋转，按原骨段的摆动变化更新世界四元数。
- `substep.mjs` 读取[排练角色导出器](../../project/terrain/geometry.mjs)实际生成的 glTF 动画通道，逐物理步插值局部旋转和位移。仅用世界坐标直线插值会漏掉摆脚下穿。脚底前、中、后三点对照原三角面，`ground.mjs` 对同一支撑窗施加等量抬升，再重建腿链。内部三点用于调整，最终由另一套全鞋面检查判断。
- `react.mjs` 从上一轮受力后的小腿两个端点与动画关节的差值算修正量，膝点调整转向，脚踝仅在摆动期修正水平位置。默认单次最大 24 毫米。前后邻帧分担，重做贴地及整段刚体、布料和水面求解。
- `index.mjs` 只生成分离副本。按签名检查工程，按系统和事件摘要防止求解设置变化。独立复核同时比较同侧腿和真正受力部位。右胫碰箱时，受力的右鞋仍可能悬空。

## 接入

以下调用从 `MapStudio/physics` 开始。输入及输出都使用世界米、Y 向上、四元数 XYZW、从 0 开始的作品帧。可注入兼容的 `createTake` 工厂。

```js
import {createTake} from './index.mjs'
import {recouple, signature, inspect} from './core/grade/recouple/index.mjs'

const request = {
  id, boxId, signature: await signature(take), axis: [1, 0, 0],
  response: {kneeGain: .3, footGain: .4, glide: .37}
}
const {outputs, report} = await recouple(take, request, createTake)
const draft = outputs.response.project
const proof = outputs.response.raw
// 独立复核返回的全部子步结果须对应 draft 和 proof。
const review = await inspect(outputs.response, fullAudit)
```

`axis` 可不传，默认使用骨盆水平轨迹的垂线。接触侧由箱位置决定。固定复现实验选世界 X 轴。可选 `options` 中 `move` 为路线靠向箱体的毫米数，负值远离。默认 −105。`stance` 为双脚分别向外移的毫米数，默认 50。`reach` 为摆动脚向箱体试探的峰值毫米数，默认 125。`turn` 为膝点绕髋踝轴旋转的角度，默认 24 度。`spread` 为外向引导向量的长度，默认 12 毫米。`lead` 为转膝峰值相对初触延时，默认 0.08 秒。`glide` 调整摆脚前进速度，单位米每秒。数值是这次试拍的候选参数，不保证适用于别的体型与走位。改变工程后从原始走位重算。

`original` 是原作，`forward` 和 `reverse` 仅改变走位偏移的正负号，`response` 采用前一次正向试算的反馈。试算保留各版工程、原始受力数据和骨架。需要撤回时直接切回 `original.project`。宿主只在用户确认后另存，禁止将不同走位的物理缓存混用。程序没有提交工程的入口。

## 复跑与证据

在 PowerShell 中设置 `CINE_CORE` 指向实验输出的 core 目录。下列运行仅写新建随机输出目录。初次输入为已签名的 `original.take.json` 和 `report.json`。新案例可直接用 SDK 显式提供编号。四版先用 0.45 米每秒，再试 0.37 米每秒。每个 `.take.json` 与同名 `.json` 分别保存可继续编辑的镜头和逐帧数据。读回工程后重新求解，核对所有作品帧关节、箱体、反馈体和冲量摘要。

```powershell
$core = $env:CINE_CORE
$out = Join-Path $core 'grade/recouple'
New-Item -ItemType Directory -Force -Path $out | Out-Null
$env:TEMP = $out
$env:TMP = $out
node --test --test-concurrency=1 core/grade/recouple/recouple.test.mjs
node --v8-pool-size=1 core/grade/recouple/run.mjs "$core/grade/portguard/run-89PjCr" $out
# 将 $run 设为上条命令打印的新目录
node --v8-pool-size=1 core/grade/recouple/retry.mjs $run $out .37
```

已完成的私有试验及独立复核可直接运行下列命令。单独新跑整面核验时，为每个工程运行 `python -B core/project/recouplecheck/review.py <take.json> <独立输出> --proof <同名.json>`。将四个核验结果目录中的 summary.json 分别以 original、forward、reverse 和 response 命名放到新核验目录，摆速复验保留其单独输出目录。早期复核需保留 index.json 中按关节细分的结果。

```powershell
$run = "$out/run-i7vPAD"
$swing = "$out/swing-gpfhTl"
$audit = "$core/project/recouplecheck"
node core/grade/recouple/verify.mjs $run "$audit/compare-oeygyki5" $swing "$audit/audit-ykcdk3gx"
```

`verify.mjs` 核对工程、逐帧流和独立检查的签名，按原参数重建动作，验证反馈源、地面和换脚。严格要求 forward、swing 的受力部位没有子步两端都离开箱子的记录。对照失败会保留。测试另覆盖换名、换侧、反向轴、过期签名、无接触、支撑脚保护和同侧腿统计漏判。

## 实测与取舍

本次为 124 帧、24 fps，刚体 192 Hz。复核从首帧求解终点开始，含帧间共 985 个采样。方向差按箱体首尾水平位移计算。下表穿入为排练角色三角面到箱面实测最大负间隙的绝对值。分离项指有冲量的代理子步中，其对应的可见部位在子步两端均与箱分离的次数。

| 副本 | 箱移 mm | 方向差 | 受力作品帧 | 对应部位分离 / 受力子步 | 穿箱峰值 mm |
|---|---:|---:|---|---:|---:|
| original | 607.39 | 0° | 69–85 | 11 / 168 | 134.195 |
| forward | 563.24 | 17.38° | 70–73 | 0 / 27 | 13.095 |
| reverse | 1137.98 | 13.08° | 68–76，93–94，97–112 | 24 / 236 | 128.080 |
| response | 448.94 | 18.10° | 70–73 | 1 / 26 | 7.448 |
| swing | 399.41 | 17.84° | 70–73 | 0 / 26 | 9.119 |

- 重视推开距离时可先复看 forward。箱子比原片提前滑开，F81 同帧偏差 503.49 毫米。反向走位引发二次碰撞，不能直接采用。
- response 的右小腿已入箱，右鞋首次受力的 F71.375 鞋面仍有 0.125 毫米间隙。单看同侧腿会把它算作通过。把减速量从 0.45 改到 0.37 米每秒，重新求解得到 swing。
- swing 的 52 个冲量点归入 26 个代理子步。右鞋峰值冲量 F71.375 为 1.914 N·s，该点距鞋面 0.0125 毫米。所有冲量点按冲量加权的平均表面距离 4.320 毫米。F71.75 右鞋入箱 9.119 毫米，右胫峰值 7.366 毫米。物理胶囊本身仅入箱 0.102 毫米。小腿和脚掌冲量分别 18.30、7.66 N·s。F79 箱轨同帧偏差最高 378.38 毫米。持续推动变为短接触，不能视作原表演等价。
- swing 和 forward 全鞋面最低净空均约 +0.142 毫米，承重最大离地 0.868 毫米，承重低点漂移 0.194 毫米。原作双鞋、双胫及异侧鞋胫的交线在这两版均已消失。髋端双大腿仍有交线，原作 917 个采样时刻，forward 为 207，swing 为 209。腿长和足长逐帧相对原作变化小于 0.00001 毫米。
- 原作到 swing 的演员涉水帧数从 65 变 66，箱子从 108 变 123，水波峰值从 14.21 变 13.53 毫米。门和布全段没有触发，未凭空增加道具反应。每版均保留原始工程独立重算。未运行 Unity，未以播放器画面验收。采样无法证明更短时间内的连续间隙，实际服装、配件和其他演员比例需要另验。
