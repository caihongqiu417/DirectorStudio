# 延长演员推箱的受力时段

本目录从一份已贴坡、可编辑的单人步行动作试算另一份动作。优先复看 147 帧正向预览。F77.875 至 F95 连续 138 个物理步满足下文的 5 毫米联合检查，合计 718.75 毫秒，约 17.25 个作品帧。鞋面仍最多穿箱 4.919 毫米，1 毫米档无合格步。反向走位出现深穿箱，保留为失败对照。两版都不可直接替换原片。

## 接入与撤回

从 `MapStudio/physics` 调用。输入为已绑定脚掌与小腿的 `cine/take@1`，需要连续的世界骨点、关节四元数、可读地面三角形、`metadata.grade.supports`、单个动态长方体和可重算的物理系统。世界坐标以米计，Y 向上，旋转顺序 XYZW，作品帧从 0 计。本次使用 24 fps 和 192 Hz 刚体。试验仅覆盖单人步行，延片拒绝额外帧轨、手掌交互及手排事件。

~~~js
import {createTake} from './index.mjs'
import {sustain, signature, pressTiming} from './core/grade/sustain/index.mjs'

const request = {id, boxId, signature: await signature(source), timing: pressTiming}
const preview = await sustain(source, request, createTake)
const original = preview.original.project
if (preview.result) {
  const proposed = preview.result.project
  const sampled = preview.result.raw
  // 供宿主对比 original 与 proposed，保留 sampled 做同一工程的独立复核。
}
~~~

传入演员和箱体编号。先锁定原工程的摘要，求解未变速轨。没有小腿初触及同侧脚掌接力时返回原作和说明，跳过候选。SDK 只返回副本，`previewOnly` 恒为真。宿主需显示原版与预览，复核可见几何及接触后再由用户决定是否另存。撤回时读回原作，恢复原片长。改走位、箱子或动作后从原始步态重新贴地和试算。烘焙后的动作包含减速，单独禁用碰撞不会抹去已写入的节奏。

- [phase.mjs](phase.mjs) 按测得的初触时刻生成严格递增的源时刻序列。默认两段速度为原速的 0.23、0.145，`pressTiming` 在脚掌续推期间加一段 0.115。接口时长参数以秒计，低层 `clock` 和 `metadata.sustain.phase` 使用作品帧。按损失的动作时长延片，保留源动作起止姿态。骨点与四元数重采后重建定长腿链、落脚窗和子步地面约束。为隔离换位影响，实验脚本才把同一 `controlPhase` 传给反向工程。
- [body.mjs](body.mjs) 用第一次重算的受力和骨盆减速驱动上身前倾与回正，随后全段再算一遍。刚体、碰撞体、质量、重力、门、布和水配置保持原值。箱轨来自对应动作的求解，未输入外加推力。重定时与上身跟随均为离线预览。
- [trace.mjs](trace.mjs) 在 Node 中记录每次 Rapier 求解后的接触冲量并和作品帧总量核对。`pressure` 统计正冲量子步，零冲量即断开。独立检查另设了受力下限。[handover.mjs](handover.mjs) 是转膝对照，尝试在脚掌开始受力时减轻小腿擦碰，试验中反而加剧脚掌穿入，未启用。

## 复跑

`CINE_CORE` 指向本机取证根目录下的 core。输入来自[上一轮试算](../recouple/README.md)中的 `run-i7vPAD`，保留未动原作 `original.take.json` 和向相反两侧偏移 105 毫米的 `forward.take.json`、`reverse.take.json`。依赖已有 Node、three 和 Rapier 0.21.0。下面两次生成各建一个随机目录，每次均打印路径。后两条命令核对本次已存结果，重跑时换成相应新目录。

~~~powershell
$core = $env:CINE_CORE
$base = "$core/grade/recouple/run-i7vPAD"
$out = "$core/grade/sustain"
$tool = 'core/grade/sustain'
New-Item -ItemType Directory -Path $out -Force | Out-Null
$env:TEMP = $env:TMP = $out
$env:UV_THREADPOOL_SIZE = '1'
node --test --test-concurrency=1 "$tool/sustain.test.mjs"
node --v8-pool-size=1 "$tool/run.mjs" $base $out --press
node --v8-pool-size=1 "$tool/run.mjs" $base $out
node --v8-pool-size=1 "$tool/verify.mjs" $base "$out/run-5Ra6I6" "$core/project/sustainview/audit-1t268dcw" "$core/project/sustainview/audit-lisnukv3"
node --v8-pool-size=1 "$tool/verify.mjs" $base "$out/run-0gBjVw" "$core/project/sustaincheck/audit-ie5zrov0" "$core/project/sustaincheck/audit-n3rddwkg"
~~~

每组 `forward`、`reverse` 的 `.take.json` 可继续编辑，`.json` 为骨架、箱轨及接触，`.hits.json` 保存受力子步，`report.json` 记录原版、减速、上身跟随三次求解的摘要与指标。读回 JSON 后重算所有关节、箱轨、子步冲量。验证脚本还会将未重定时的正向路线沿 X 再移 380 毫米，实测无触箱，无减速候选，箱心因坡地自移 35.904 毫米。最后两项独立审核目录可省略，此时只核验工程、参数和求解重放，不判断可见表面。

要重做[独立整面检查](../../project/sustaincheck/README.md)，另指定独立输出目录。在对应工程旁保留同名骨架文件。以下为 147 帧示例，需 Python 和 NumPy。

~~~powershell
$target = "$core/project/sustainview"
$env:OMP_NUM_THREADS = $env:OPENBLAS_NUM_THREADS = '1'
python -B core/project/sustaincheck/sample.py "$out/run-5Ra6I6/forward.take.json" $target --baseline "$base/forward.take.json"
python -B core/project/sustaincheck/sample.py "$out/run-5Ra6I6/reverse.take.json" $target --baseline "$base/reverse.take.json"
~~~

## 实测取舍

按 192 Hz 独立测量，表中的连续受力下限为每步平均法向力达到箱重的 10%。联合检查要求各受力点和对应可见骨段在同一子步端点接触箱体，受力点距该骨段表面不超过 5 毫米。两端均需有承重脚，承重离地和滑移不超过 1 毫米，双鞋不穿地，左右腿无交线，全身穿箱不超过列出的容差。F 数字代表物理步终点，统计包含首个终点对应的完整一步。箱移按首尾箱心水平距离计算。

| 工程 | 帧数 | 箱移 mm | 最长受力 ms | 联合 5 mm 持续 ms | 最深穿箱 mm |
| --- | ---: | ---: | ---: | ---: | ---: |
| 原片 original | 124 | 607.39 | 677.1 | 0 | 134.195 |
| 正向未减速 forward | 124 | 563.24 | 104.2 | 5.2 | 13.095 |
| 反向未减速 reverse | 124 | 1137.98 | 630.2 | 0 | 128.080 |
| 两段正向 run-0gBjVw | 143 | 231.05 | 807.3 | 593.75 | 4.919 |
| 两段反向 run-0gBjVw | 143 | 1162.71 | 1083.3 | 0 | 126.102 |
| 三段正向 run-5Ra6I6 | 147 | 223.75 | 947.9 | 718.75 | 4.919 |
| 三段反向 run-5Ra6I6 | 147 | 1154.65 | 1125.0 | 0 | 122.959 |

- 正向三段比原动作多 23 帧，未循环或停帧。原片受力标记有 17 个作品帧，正向未减速版仅 4 个。新版 F71 至 F97 共 27 个作品帧有冲量，拆到物理步后是 F70.375 至 F73 的 22 步及 F73.875 至 F96.5 的 182 步，中间断开 6 步。小腿和脚掌分别累计 18.352、39.822 N·s。联合 5 毫米段累计 33.056 N·s。收紧至 3 毫米剩 531.25 毫秒，1 毫米为零。
- 与最长受力段对应的源动作相比，正向三段的骨盆水平速度从 0.848 降到 0.123 米每秒，收势最高 1 倍速。上身跟随峰值约 3.56 度，添加跟随后箱轨及作品帧接触无变化。若只用两段且硬压回原 124 帧，收势最高需 1.867 倍速。开关演员与箱子配对后，正向三段受力前箱心差为零，末帧水平差 221.064 毫米。推箱距离明显短于原片。
- 正向三段 1169 个离散时刻的左右鞋最低间隙为 +0.185、+0.158 毫米，最大承重离地 0.868 毫米，最大滑移 0.194 毫米。F75.875 至 F77 有 10 个右胫受力步的前后端均离箱，F81.5 右鞋穿箱最深。双大腿仍有 254 个时刻存在交线。反向 F89.375 右胫最深，另有 6 个受力步对应部位双端离箱，联合检查不通过。
- 正向三段里演员与箱子分别有 89、146 个涉水帧，波峰 13.84 毫米，门和布未触发。两个走位均已从保存文件读回重放，系统设置和子步冲量逐项一致。整面检查采用排练骨架与单骨绑定网格，无法排除采样之间更短的穿插，未使用引擎播放器。局部合格时窗不代表整段合格，真实服装、其他身材和新路线仍需重算及复验。
