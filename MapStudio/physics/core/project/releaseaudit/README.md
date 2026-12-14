# 从接近、短暂脱开到正式松手

[正面原速](~/Documents/ZaojingReview/CinePhysics-1213/core/project/releaseaudit/film-uvlm041u/front.mp4) · [背面原速](~/Documents/ZaojingReview/CinePhysics-1213/core/project/releaseaudit/film-uvlm041u/back.mp4) · [罗盘逐帧报告](~/Documents/ZaojingReview/CinePhysics-1213/core/project/releaseaudit/review-GEXRmn/0.retreat.summary.json) · [杯子逐帧报告](~/Documents/ZaojingReview/CinePhysics-1213/core/project/releaseaudit/review-GEXRmn/1.retreat.summary.json)

**两份退手工程都需要复核 F11–13。** 这三帧播放器仍标记正在接触，`surfaceGap` 为零。实测手套已经离开道具，F14 又贴近。若只核对交接帧、松手帧或整个片段有无相交，这三帧都会漏掉。

两段片均先放罗盘再放杯子，每件 52 帧、24 帧每秒。左侧是退手版两人骨架，中间和右侧是早期版与退手版同机位手部近景。两版沿两只递出掌心的中点取景。CPU 用原播放器保存的最终蒙皮和实物三角面逐帧做深度测试，颜色用于识别递出方、接收方和道具。完整 104 帧，1408 × 712。未运行播放器，未改写工程。

## 逐段结论

| 退手版接触证据 | 罗盘 | 杯子 |
|---|---:|---:|
| F0 | 开场已近触 | 开场已近触 |
| F11、12、13 递出手套与实物间隙，毫米 | 3.776、4.503、3.434 | 3.902、5.020、4.304 |
| F12 掌垫到实物表面，毫米 | 7.049 | 14.000 |
| F12 掌垫到指定握点，毫米 | 15.521 | 16.973 |
| F14 手套重新贴近，毫米 | 0.497 | 0.988 |
| 接收手首次进入 16 毫米范围 | F20，4.945 毫米 | F20，5.469 毫米 |
| F35 → F36 递出手最近面，毫米 | 0.408 → 5.789 | 0.653 → 5.492 |
| F36 至片尾 | 无再次近触或相交 | 无再次近触或相交 |

两件都是有意抓空的镜头。接收手没有到达近触带。F0 已经持有，实际发生首次握持的时间未知。F35 仍在近触带，F36 已离开。用对应顶点直线运动做额外估算，两件的 3 毫米边界都落在 F35.48584 至 F35.48609 内。该小数帧区间只表示一处阈值跨越。播放器没有采到这个时刻，也没有测到表面受力或摩擦。

## 为什么要同时检查整帧和帧间

| 同一套验收器 | 罗盘 | 杯子 |
|---|---|---|
| 早期原包 | F3–8 手套对道具共 175 对相交 | F6–7 手套对杯 24 对，F20 接收手皮肤对杯 16 对，F29 两手 143 对 |
| 已修整帧的中间包 | 整帧及帧间未检出相交 | 整帧为零。F19→20 皮肤对杯身 3342 对，F28→29 露出的手指对另一只手皮肤 2584 对 |
| 三键退手版 | 整帧及帧间未检出相交。持有间隙需复核 | 整帧及帧间未检出相交。持有间隙需复核 |

早期版只核实了整帧，未覆盖的帧间数量为 `null`。中间包的 5926 对逐一回到各自时刻用原三角面复测。每个区间按相交面配对去重，不代表同一时刻碰到这么多面，也不代表穿透深度。最新两件每帧都测了四手对物件及六组异手组合。当前检查覆盖手部子网格，不含身体、衣料、发丝、自碰、材料厚度或隐藏支点。共面退化、距离为零而无法确认穿面时需单独复核。

[早期杯子](~/Documents/ZaojingReview/CinePhysics-1213/core/project/copy-bJRbtJ/1.directorpack) · [只修整帧的杯子](~/Documents/ZaojingReview/CinePhysics-1213/core/project/review08/1-avoid.directorpack) · [三键罗盘](~/Documents/ZaojingReview/CinePhysics-1213/core/project/retreat/world-1opy8km6/0.directorpack) · [三键杯子](~/Documents/ZaojingReview/CinePhysics-1213/core/project/retreat/world-1opy8km6/1.directorpack)

## 接入

`index.mjs` 与 `witness.mjs` 可在浏览器或 Node 中运行，不依赖 Unity。逐帧报告目录为 [review-GEXRmn](~/Documents/ZaojingReview/CinePhysics-1213/core/project/releaseaudit/review-GEXRmn/)。工作台须独立保留可信的 `binding.json`，从当前实际工程字节重新计算 SHA-256。只有作品、帧率、采样和证据都相符时才展示这份结果。

```js
import {verifiedAudit, contactPhases} from './index.mjs'

const report = await verifiedAudit(
  binding['0.retreat'], currentCopy, evidenceBytes, intervalBytes
)
const row = report.timeline[tick]
show(row.holdGap, row.holder, row.receiver, row.pairs, row.nextPairs)
const receiver = report.playback.receiver
show(receiver.firstApproach, receiver.firstNear, receiver.firstIntersection)
```

- `evidenceBytes` 和 `intervalBytes` 分别是同名 `.evidence.json` 和 `.intervals.json` 的原始 Uint8Array。旧片缺少帧间距离报告时传 `null`。倒放传第五个参数 `-1`，事件按观察方向重新判定。原片的持有、松手、收势区间始终按作者时间轴判断。
- 已核实的数据可直接调用 `auditRelease(data,{intervals,direction:1})`。只有单组距离可调 `contactPhases(samples)`，每帧传 `{mm,pairs}` 或 `{lowerMm,pairs:0}`，未知传 `null`。单组接口只分期，不签发通过结论。
- 默认以小于 16 毫米标记接近，≤1.5 毫米进入近触，≥3 毫米才离开，避免来回翻转。这些是便于导演排查的可调容差。改变近触或离开阈值需重新做匹配的帧间距离检查。证据没有确切距离时只给下界。手套在近触带内也无法证明十指形成有效夹持。
- `intersect`、`geometricSeparation`、`geometricReturn` 分别记录整帧几何相交、相交后首次证实有正间隙和再次相交。`near`、`leave`、`nearReturn` 单独表示容差带。缺帧时不跨缺口推断分离或再次接触。真实镜头未见收势再碰，测试将既有实际面重排来验证这个分支。
- `status` 为 `blocked` 时检出了相交，`review` 表示间隙、时序或证据需要复核，`withinTolerance` 只说明给定表面与容差检查符合预期。没有授权自动改工程。成功交接还需检查持有权转移，本轮只验有意落空。
- `*.summary.json` 的 `rows[t].giver/take/betweenHands` 包含材质、面编号、最近点和距离。原始见证面是原生世界坐标，单位米。汇总中的 `points` 转为 SDK 的 `[-x,y,z]`。通过 `verifyGap` 可独立复核一个面配对，完整的全局最小值与交叉总数需回读已绑定的原始网格。摘要仅绑定已知实测，不能替代可信来源。

## 复测

在本目录运行。既有本地 Player 归档只读。Python 3.14、NumPy、SciPy 处理三角面，Node 24 运行测试，Pillow 和 FFmpeg 仅用于诊断片。

```powershell
$root = '~/Documents/ZaojingReview/CinePhysics-1213/core/project'
$area = "$root/releaseaudit"
$env:TEMP = $env:TMP = $env:MAP_DIST = $area
$env:OPENBLAS_NUM_THREADS = $env:OMP_NUM_THREADS = '1'
$env:RELEASE_REVIEW = "$area/review-GEXRmn"
node --single-threaded --test --test-isolation=none release.test.mjs

# 如需完整重算，每个步骤取实际打印的新目录。
$raw = (python -B -X utf8 extract.py $root)[0]
$intervals = (python -B -X utf8 between.py $raw)[0]
$swept = (python -B -X utf8 regression.py $root)[0]
$env:RELEASE_REVIEW = node --single-threaded run.mjs $area $raw $intervals $swept | Select-Object -Last 1
node --single-threaded --test --test-isolation=none release.test.mjs
python -B -X utf8 film.py $env:RELEASE_REVIEW
```

本轮 9 项测试通过。换位检验对实测面平移、镜像、重排手部编号并替换演员与材质名称。倒放按原片帧号逆序复判。两类测试均未让播放器重新生成动作。错包、改面、缺帧、错配检查阈值均拒绝。

面间距离沿用 [clearance.py](../../../grasp/clearance.py) 的点面、边边、穿面判定。穿插复用 [sweep](../sweep/README.md) 绑定的线性扫掠。新增帧间检查只针对递出手与物、接收手与物、两只主手三组。每对先扣除共同平移，利用剩余顶点最大位移给出间隙变化上界。在端点都不近触或都未离开时，递归寻找中途进入或脱开的证据。无法排除时保留未决。初次以 1/256 帧细分，杯子 F31→32 仍未决。细化到 1/4096 帧后两件本轮均无未决。遇到两端跨越阈值时只定位一处跨越，不能据此断言区间内没有反复。
