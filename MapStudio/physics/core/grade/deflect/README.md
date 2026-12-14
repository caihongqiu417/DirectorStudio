# 挤过箱子后重新落脚

对照三段 147 帧试拍。正向保留 F0 至 F95，再横移 80 毫米落脚，避开后来穿过箱面的大腿。反向先重排前几步，再调整推箱后的落点。三版都保留持续推力，末帧骨盆、左右脚跟回到原来的水平位置。工程均为独立预览，旧底片不改。

**反向有显著走位代价。** 原先两条路线横向间隔 210 毫米。反向三角地面版 F85 的骨盆相对自身原路已移 195 毫米，距正向只剩 15 毫米。反向分块版移了 212 毫米，越过正向 2 毫米。若导演要求演员在原位置推箱，应保留失败原版供重新排练。不能把这些候选解释为原地就能解决穿箱。

## 如何接入

从 `MapStudio/physics` 开始。输入是已贴坡、含双脚支撑时段和可见地面的单人 `cine/take@1`。世界坐标采用右手系，米，Y 向上。预览前读回原工程及该工程的同名 `.json` 实测骨架和箱体轨。先从上游清单确认两者摘要。新工程仍使用同一套刚体、场景、道具、布、水、时间线和演员驱动参数。

~~~js
import {deflect} from './core/grade/deflect/index.mjs'
import {observe,backend} from './core/grade/bedmesh/solve.mjs'
import {createSession,createTake} from './index.mjs'

const request = {
  id, boxId, signature:record.token, proof:record.proof,
  axis:[1,0,0], approachMM:0, releaseMM:80, returnPart:1
}
const trial = await deflect(source, originalRaw, request)
if (trial.project) {
  const result = await observe(trial.project, {id,boxId,floorId:source.metadata.grade.bedId})
  const editor = createSession(source)
  const draft = editor.propose(trial.project)
  const view = createTake(draft.project, {rigid:backend})
  try {
    const frame = view.at(tick)
  } finally {
    view.dispose()
  }
  // 核对受力、演员网格、支撑、箱体去向与导演走位。
  // 仅在用户确认后调用 editor.approve(draft.id) 并另存。
  // 放弃调用 editor.discard(draft.id)，撤销与重做使用同一会话。
}
~~~

- `deflect` 从原片首次真实腿脚冲量确定受力侧，选择当时的另一只承重脚和随后两个完整支撑窗。找不到接触时保留原片。方向默认取水平行进方向的垂线，或用 `axis` 指示排练轴，符号由演员相对箱心的位置决定。试拍指定世界 X 轴。输入变化需重测。函数没有批准、覆盖或自动验收入口。
- `approachMM` 控制首次受力前分几步达到的侧移毫米数，`releaseMM` 控制支撑结束后追加侧移。承重期间脚印位置恒定，脚跟和趾端分别对原三角形取高度。髋高受两腿可达性限制，按固定骨长求膝点，更新关节旋转。对子步内的贴地风险，每次整段重新构造腿链。使用 `plantMM` 限制支撑脚的初始法线高度余量，`openMM` 可在支撑时额外向选定方向打开脚步，单位毫米。
- `returnPart` 取 0 至 1，表示收势返回原路线的比例。可选 `delay` 以作品帧计，代表侧移相对承重结束的时间差。实验参数 `lead` 可用原有重定时时钟提前减速，保留起止采样。主候选均不改时钟，两个参数均为 0。提前减速曾使反向试拍在提速接力时再次穿箱，未用于主候选。
- 此方法按受力证据离线重排脚印，参数由有限试算选择。保留原有烘焙上身反应与速度变化。未闭环控制全身平衡、重心或肌力。只有新求解及独立整面审核能说明剪辑实际保留多少推箱动作。内部边处理的三角地面必须使用 [bedmesh 后端](../bedmesh/README.md)，旧后端不识别该形状。

## 全段结果

每秒 24 个作品帧、192 个物理步。F0 至 F146 含帧间共 1169 次采样。每版都重新计算动态箱子和角色受力，同一演员对箱体禁用碰撞仅作为额外物理对照。采用 [bedcheck 的全身三角面测量](../../project/bedcheck/README.md)。连续受力要求各步平均法向力至少达到箱重的 10%。联合要求每个受力点均在同一端点满足对应可见部位到箱、力点离该部位不超过 5 毫米，子步两端鞋不穿地、承重不离地和不滑动超过 1 毫米、两腿无交线、全身入箱不超过 1 毫米。离箱按有力的对应部位在子步两端都分离计数。

| 版本 | 受力最长 ms | 联合最长 ms | 最大入箱 mm | 离箱步 | 箱移 mm | 箱子入地 mm |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 正向三角地面原版 | 1057.292 | 718.750 | 22.126 | 100 | 807.18 | 2.172 |
| 正向重排 | 1083.333 | 718.750 | 3.220 | 12 | 455.94 | 2.172 |
| 反向三角地面原版 | 338.542 | 182.292 | 38.177 | 78 | 1623.61 | 5.157 |
| 反向三角地面重排 | 1015.625 | 770.833 | 3.539 | 5 | 437.67 | 2.280 |
| 反向分块原版 | 578.125 | 5.208 | 114.857 | 183 | 1712.16 | 未另测 |
| 反向分块重排 | 807.292 | 760.417 | 3.310 | 11 | 224.64 | 0.917 |

- 正向三角地面 F96 首次改变骨架，F119.375 右大腿深穿消失。峰值改在 F72.125 右胫。F77.875 至 F95 连续 138 步符合联合条件。演员最大横移 80 毫米，箱心首尾水平位移与原版的末点差为 367.2 毫米。
- 反向两版均从 F9 开始分配脚步。三角地面 F76.625 至 F95 连续 148 步达标，骨盆最大横移 295 毫米。分块版 F76.875 至 F95 连续 146 步达标，最大横移 272 毫米。两者最大穿入均发生在 F71 右胫。末帧箱心与原版水平相差 1187.3、1490.4 毫米。两版脚跟横向顺序在过渡时短暂交换，左右鞋、左右小腿及异侧大小腿未发现表面交线。髋端双大腿仍有交线。
- 三版累计腿脚法向冲量依次为 54.907、56.692、51.140 N·s。相对关掉演员和箱体配对的对照，末帧箱心水平多出 444.640、426.870、225.800 毫米的差距。最大可见鞋底承重间隙分别为 0.868、0.895、0.866 毫米，漂移 0.194、0.302、0.304 毫米，未测到鞋底穿地。腿骨及脚掌长度变化低于 0.00001 毫米。头尾位置一致不能证明表演完全一致。
- 只重排落脚时，反向两路仍有 1.038 和 1.039 毫米支撑间隙，导致联合合格时间为零。保留 `run-7xJTas` 和 `run-NrZC6m` 起始试验。单独改到 210 毫米提前移动的分块候选 `run-URQDak`，脚尖目标又在整帧进入箱体约 22 毫米。切换走位、物理步长、鞋形、地面或演员后必须重新求解。此处尚未证明泛化。
- 三角地面 200 毫米候选 `run-jXUOjW` 在 F78.25 有四张面的相交判定不一致，保留 `reject-8_fj95v3/rejected.json`，不作为可用结果。所有测量仅覆盖离散采样和排练演员网格。

## 文件与命令

设置 `CINE_CORE` 为本机取证根目录内的 core。读取 `grade/bedmesh/run-ByBZC0` 的同名四类原始轨和 `report.json`。运行依赖已有 Node、Rapier、three、Python 和 NumPy，单线程 CPU，不启引擎。所有生成命令创建新目录。详见[主面与反面原速复拍](../deflectview/README.md)。

| 镜头名 | 可编辑原件所在目录 | 重排目录 | 原版核验 | 重排核验 |
| --- | --- | --- | --- | --- |
| forward-fixed | 上游目录 | run-aAWoB5 | project/bedcheck/review-qa1f4ps0 | review-ga8x_1pl |
| reverse-fixed | 上游目录 | run-ql1jwA | review-mzwsoram | review-9qz9qpap |
| reverse-boxes | 上游目录 | run-I3f2cr | project/bedcheck/audit-60djgvad | review-9w1kcwao |

无路径前缀的目录均位于 `grade/deflect`。每组保留 `.take.json` 可编辑工程、同名 `.json` 全身及箱轨、`.steps.json` 逐步箱体、`.hits.json` 受力关节与 `.response.json` 地面合力。每项摘要归入 `report.json`。命令行依次传入原件目录、输出目录、镜头名、提前横移、追加横移、延迟、回位比例、提前减速、承重间隙、横向开步。

~~~powershell
$core = $env:CINE_CORE
$base = "$core/grade/bedmesh/run-ByBZC0"
$out = "$core/grade/deflect"
$tool = 'core/grade/deflect'
New-Item -ItemType Directory -Path $out -Force | Out-Null
$env:TEMP = $env:TMP = $env:MAP_DIST = $out
$env:OMP_NUM_THREADS = $env:OPENBLAS_NUM_THREADS = $env:UV_THREADPOOL_SIZE = '1'
node --test --test-concurrency=1 "$tool/deflect.test.mjs"
node --v8-pool-size=1 "$tool/run.mjs" $base $out forward-fixed 0 80 0 1
node --v8-pool-size=1 "$tool/run.mjs" $base $out reverse-fixed 195 100 0 1 0 .68 40
node --v8-pool-size=1 "$tool/run.mjs" $base $out reverse-boxes 212 60 0 1 0 .68 40
~~~

以下复核已留存的三组结果。用新目录复现时按首行打印的实际输出替换路径。最后两行分别重算一个完整镜头和定位失败样本。验证脚本在内存中验证提案、确认、撤销重做、重新打开、回拖及全部物理子步，未替用户保存任何批准。

~~~powershell
node --v8-pool-size=1 "$tool/verify.mjs" $base "$out/run-aAWoB5" "$out/review-ga8x_1pl"
node --v8-pool-size=1 "$tool/verify.mjs" $base "$out/run-ql1jwA" "$out/review-9qz9qpap"
node --v8-pool-size=1 "$tool/verify.mjs" $base "$out/run-I3f2cr" "$out/review-9w1kcwao"
python -B core/project/sustaincheck/catalog.py "$out/review-ga8x_1pl" "$out/review-9qz9qpap" "$out/review-9w1kcwao"
python -B core/project/bedcheck/run.py "$out/run-ql1jwA/reverse-fixed.take.json" $out
python -B "$tool/reject.py" "$out/run-jXUOjW/reverse-fixed.take.json" $out
~~~
