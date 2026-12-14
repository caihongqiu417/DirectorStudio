# 贴坡行走时调整摆动脚

这项试拍调整演员的摆动脚，重新求解脚、箱子、门、布和水。保留原工程、走位、髋轨、支撑区间、箱体尺寸、原位、质量和驱动力。输出仍是可编辑的 `cine/take@1`，没有叠加画面修正。两条碰箱路线的峰值都降低，第二条的轻微擦碰延续更久，确认前请对照原版。

## 接工作台

在原来已贴坡、已绑定鞋底和小腿、已应用 `feedback` 的工程上使用。可以先确认膝盖试拍。需要两段腿骨、脚跟和脚尖世界坐标、世界四元数、支撑区间、静态地形截取和独立动态单盒道具。坐标为右手 Y 向上，长度为米，四元数为 xyzw。依赖项目中已有的腿骨数学、原始地形采样和有向盒距离函数，后端通过 `open` 注入。

```js
import {createSession, createTake} from '../../../index.mjs'
import {optionsFor, tryStep} from './index.mjs'

const session = createSession(source)
const opt = optionsFor(source).find(c => c.id === actorId && c.boxId === bodyId)
if (opt) {
  const result = tryStep(source, opt, createTake)
  showNote(result.note)
  if (result.project) {
    const offer = session.propose(result.project)
    if (await confirmPlayback(source, offer.project)) {
      session.approve(offer.id)
      await saveCopy(session.project)
    } else session.discard(offer.id)
  }
}
```

`showNote`、`confirmPlayback` 和 `saveCopy` 由宿主提供。撤销先看 `session.undo()` 的预案。接口返回 `action:'step'`、演员 `id` 和 `boxId`。可在第四、五参数传 `report(pass,tick)` 和 `observe(project,frame)`，进度分原作、轻调和较大调整三轮。观察回调会收到各个实际求解的预案，可能包括随后被筛掉的方案。应以返回的 `project` 判断是否可展示。未触发或候选全被拒绝时只给说明和统计，保留原工程。

`metadata.stepAdjustment` 记录 `before`、`after`、`geometry`、`settings`、`attempts` 和 `pathMm`。当前试验支持一次只针对一个独立箱体。换位后从 `metadata.levelWalk` 重建步态，清空已有 `kneeAdjustment` 与 `stepAdjustment`，再按新路线选择试拍。挪箱、改驱动时也要让旧统计失效。若希望照新道具位置重新选脚步，应先恢复原步态或撤销上次试拍。单删统计不会恢复已经写入预案的骨点。

## 为什么调整时机

沿脚跟到脚尖的整条线段按线性变化的半径测量，箱子采用当帧实际求解出的旋转和位置。只在未承重的脚上找出穿入最深的一段连续接触。接触后箱子会转向，原轨上另一只脚稍后碰到的箱面可能已经改变。因此先试这一段，重算整场再判断。没有按演员名、道具名、固定帧或路线选择动作。

用盒面间隙的水平梯度估计收脚方向，在接触之前稍微提前迈脚，接近时顺着该方向减速收脚，再恢复到原落脚点。影响范围向前后各延伸约 0.17 秒，到承重边界缩短并归零。两套试拍参数分别为每秒 0.096 米与 0.384 米的校正速度，提前量为 1/48 秒与 1/24 秒。脚跟改动上限 36 毫米，校正量的帧间变化上限为每秒 450 毫米。

按原三角面恢复脚跟、脚尖各自的离地高度，维持原脚掌长度。用双骨逆运动学从固定髋和新脚跟解膝点，沿原腿弯方向调整。每个改变的脚掌在含两端的九处复核地形，骨长误差上限 0.001 毫米，端点高差变化和中间采样新增穿地上限 0.01 毫米。已承重的整条腿不改。地形缺失、伸直无法稳定求解、超出腿长时拒绝该次试拍。

候选需降低脚掌峰值，同时小腿峰值、全段脚掌穿入平方和、超过 5 毫米的单脚帧数均不增加。脚跟追随误差和承重漂移允许各增加至多 0.1 毫米。箱体同帧偏差上限 100 毫米，保持是否推箱、关节角、布料顶点和演员逐帧触水状态。以上是试验筛选值，可以根据镜头验收要求复核。统计里的 `energy` 仅为脚掌穿入量的平方和，单位平方毫米。`over1` 和 `over5` 按每只脚每帧分别计数。

## 实测结果

工作台保存的两份已调膝镜头和一份未触发对照。每段 124 帧、24 帧每秒，刚体求解 192 Hz。下表长度均为毫米。

| 走位 | 脚掌最大入箱 | 小腿最大入箱 | 脚跟最大追随偏差 | 支撑脚跟漂移 | 箱子水平净位移 |
| --- | ---: | ---: | ---: | ---: | ---: |
| X +8、Z +69 厘米 | 2.74 → 2.11 | 4.47 → 4.32 | 3.52 → 2.54 | 1.02 → 1.02 | 127.23 → 106.59 |
| Z +75 厘米 | 11.01 → 6.19 | 16.05 → 14.44 | 9.89 → 5.61 | 0.46 → 0.22 | 678.51 → 718.07 |
| 原位穿过门帘 | 0 | 0 | 6.74 | 0.34 | 67.08 |

- 第一条路线改变右脚第 4 至 11 帧，最大移动 5.75 毫米。第 7 帧脚掌穿入从 1.16 增到 1.73，第 8 帧从 2.74 降到 2.11。脚尖支撑漂移保持 1.30 毫米。
- 第二条路线第 8 帧右脚跟距箱子 57.6 毫米，穿入来自脚尖。改变右脚第 5 至 12 帧，最大移动 32.97 毫米。第 8 帧右脚从 11.01 降到 5.93，第 25 帧左脚从 6.10 增到 6.19。超过 1 毫米的单脚帧数由 4 增到 7，超过 5 毫米的由 4 减到 3。脚尖支撑漂移保持约 0.72 毫米。
- 只转脚尖或单纯挪开整只脚时，第二条路线全段脚掌仍分别进入 9.52 和 9.26 毫米，小腿反而进入 36.69 和 33.29 毫米。两案均排除。可用 `alternatives.mjs` 复跑。
- 两条碰箱路线的骨盆、承重期整腿骨点和世界旋转逐帧相同，脚掌局部向量误差小于 10⁻¹² 毫米。踝部相对转角最大改变 0.45 和 4.17 度，校正量帧间转角最大 0.27 和 2.10 度。真实刚体脚掌的最小离地间隙仍是约 −0.07 和 −0.66 毫米。刚体小腿与箱子的最大相交从约 0.002 增至 0.042 和 0.094 毫米。
- 箱子同帧最大偏移 22.40 和 46.56 毫米，推箱受力帧数 11 → 12 和 22 → 26。演员三路均涉水 124 帧。前两条路线的箱子触水分别为 117 → 117 和 111 → 112 帧，逐帧波峰最大差为 0.61 和 2.35 毫米。门角和布顶点轨迹完全相同。原位对照保留 3 帧碰门和 21 帧碰布，未产生试拍改动。

图像为骨架示意，入箱量按骨点和半径在作品帧测得。没有测量鞋服蒙皮，也没有对作品帧之间的整段扫掠给出保证。第二条路线轻擦时间变长，适合保留为可选预览。单进程完整试算两条碰箱路线分别约 4.4 和 4.6 秒，未触发的路线约 1.7 秒，播放前先缓存。

## 复现

在 `MapStudio/physics` 执行。设置 `WALK_INPUT` 为保存了 `knee-0.take.json`、`knee-1.take.json`、`unchanged-2.take.json` 的工作台目录。互换走位对照还需同一工作台的 `moved-0.take.json`、`moved-1.take.json`。设置 `WALK_OUTPUT` 为已有的独立输出目录。`$run` 和 `$movie` 使用对应脚本打印的新目录。

```powershell
$env:TEMP = $env:TMP = $env:WALK_OUTPUT
node --test --test-concurrency=1 core/grade/step/step.test.mjs
node core/grade/step/run.mjs "$env:WALK_OUTPUT" "$env:WALK_INPUT"
node core/grade/step/reblock.mjs "$env:WALK_INPUT" "$run"
node core/grade/step/alternatives.mjs "$env:WALK_INPUT" "$run"
node core/grade/step/movie.mjs "$env:WALK_INPUT" "$run"
./core/grade/step/play.ps1 "$movie"
```

单测用合成平地，涵盖反向、换名、支撑锁定、空触发、关节门排除与中断释放。输出 `run-*/report.json`、`*-step.take.json` 和逐帧 `*.trace.json`。重新打开并重算、回拖、撤销和重做预案均已核对。未触发对照另存原样副本，便于复查。互换走位后两条工程的骨点和求解摘要与工作台已保存的换位版一致，见 `reblock-*/report.json`。单独移脚、转脚的对照见 `trials-*/report.json`。

视频工具采用 Windows 上已有的 Python、Pillow、微软雅黑和 FFmpeg。上方固定全身机位，下方反面近景跟随靠近箱子的脚。输出 `movie-*/view.mp4`、`check.png`、`framehash.txt`、`realtime.txt`。原速 24 帧每秒，372 帧、15.5 秒，解码无重复和掉帧。
