# 持有时让道具靠近递出手

[正面原速](~/Documents/ZaojingReview/CinePhysics-1213/core/project/holdfit/check-RD4J1b/front.mp4) · [背面原速](~/Documents/ZaojingReview/CinePhysics-1213/core/project/holdfit/check-RD4J1b/back.mp4) · [罗盘逐帧结果](~/Documents/ZaojingReview/CinePhysics-1213/core/project/holdfit/check-RD4J1b/0.report.json) · [杯子逐帧结果](~/Documents/ZaojingReview/CinePhysics-1213/core/project/holdfit/check-RD4J1b/1.report.json)

**适合给导演预览手套与实物的贴近程度。** 两件退手版中，递出手在 F11–13 短暂离开近触带。修正只平移道具，两件都只改变了 F9–14。四只手、物件旋转与缩放、交接时序、F36 松手和落地保持原轨迹。两个版本的原始工程可以继续编辑，[罗盘](~/Documents/ZaojingReview/CinePhysics-1213/core/project/retreat/world-1opy8km6/0.directorpack)和[青釉杯](~/Documents/ZaojingReview/CinePhysics-1213/core/project/retreat/world-1opy8km6/1.directorpack)。本轮没有启动播放器或写入工程。

两段片均为每秒 24 帧，各 104 帧。先放罗盘再放杯子，单件 52 帧。左列固定双人骨架，中列是实采的原始手部与道具，右列把同一批道具顶点按预览曲线平移后重新投影。两列共用同帧摄影机，CPU 深度测试，不含正式光照、衣料或成片遮挡。

## 实际效果

距离单位为毫米。手面指整只手的最终蒙皮到道具实际三角面的最小距离。

| 量测 | 罗盘 | 杯子 |
|---|---:|---:|
| F11 手面间隙 | 3.776 → 1.010 | 3.902 → 0.844 |
| F12 手面间隙 | 4.503 → 1.399 | 5.020 → 1.368 |
| F13 手面间隙 | 3.434 → 1.400 | 4.304 → 1.395 |
| F12 掌垫到实际表面 | 7.049 → 4.188 | 14.000 → 11.969 |
| F12 掌垫到指定握点 | 15.521 → 14.609 | 16.973 → 16.051 |
| F12 拇指面到道具 | 5.922 → 3.211 | 8.545 → 6.048 |
| F12 食指面到道具 | 35.977 → 34.228 | 19.074 → 18.361 |
| 最大平移，F12 | 3.105 | 3.656 |
| 修正量相邻帧变化峰值，F14 | 1.897 | 2.356 |

手套先接近，[罗盘手指](~/Documents/ZaojingReview/CinePhysics-1213/core/project/holdfit/check-RD4J1b/0.digits.json)和[杯子手指](~/Documents/ZaojingReview/CinePhysics-1213/core/project/holdfit/check-RD4J1b/1.digits.json)仍未稳定夹持。特别是杯子 F12，掌垫到指定握点仍有 16.051 毫米。单独平移实物不能修复握姿、证明受力或保证握紧，需要手部绑定、材质与动作的进一步检查。

下表在受影响帧前后各加一帧，比较 F8–15 的位置向量差分模长峰值。每阶使用窗口内完整样本。相邻位移、一阶速度变化和再下一阶变化分别以毫米每帧、毫米每帧²、毫米每帧³列出。该窗口外涉及修改帧的相应差分也纳入求解限制。

| 物件中心 | 罗盘原轨 → 预览 | 杯子原轨 → 预览 |
|---|---:|---:|
| 一阶差分 | 59.990 → 59.985 | 60.042 → 60.037 |
| 二阶差分 | 15.314 → 15.241 | 15.144 → 15.074 |
| 三阶差分 | 8.051 → 8.046 | 7.750 → 7.745 |

只沿最近点方向平滑时，杯子三阶峰值升至 8.460。该[初版实测](~/Documents/ZaojingReview/CinePhysics-1213/core/project/holdfit/check-aRNktU/)不用于接线。最终版让位移在近触约束内略微偏转。整体峰值未升高，个别帧仍有变化，这些数字不能保证每位观众都看不出差异。

## 接线

使用 [check-RD4J1b](~/Documents/ZaojingReview/CinePhysics-1213/core/project/holdfit/check-RD4J1b/) 中与作品对应的原始字节。宿主独立保管 `binding.json`，按当前工程字节计算 SHA-256。不能信任从待验文件里取出的摘要。

```js
import {openHoldPreview} from './review.mjs'

const preview = await openHoldPreview(binding[id], currentCopy, planBytes, scanBytes)
const shown = preview.at({
  copy: currentCopy, prop: 'prop:' + objectId, tick,
  position: currentWorldXYZ, space: 'unity'
})
// 只更新预览层。放弃时直接恢复 currentWorldXYZ。
```

- `planBytes` 与 `scanBytes` 是同一件作品的 `.plan.json`、`.scan.json` 原始 Uint8Array。位置用三元素数组，世界米。默认 `space:'sdk'` 为右手系，原生 Unity 世界坐标使用 `space:'unity'`，仅将世界 X 从 SDK 取反。输出为新的绝对位置。始终传入同一帧尚未叠加这条轨道的原始位置，不能累加到上一帧或反复加到同帧。
- 原生 `StagePlayback.Contact.cs` 的 `Carry` 在持有时按掌心和握点重写道具位置，随后 `FitTransferFingers` 根据实物表面处理手部。预览应在原生接触求解完成后、绘制之前只叠加物件世界平移，先缓存原姿态，每次更新前恢复。将这条曲线直接写成普通物件键会被持有约束覆盖。若改在手部求解之前应用，或重算了手、旋转、缩放、材质、物件拓扑、走位或其他接触，需要重新采样验收。
- 已由宿主核实的轨道可直接用 `previewHold(plan,{copy,prop,tick,position,space})`。它按包、对象、时间和原始位置检查，单独调用不验证整个轨道摘要。
- 生成新预览用 `planHold(evidence,{positions})`，`evidence` 取 [releaseaudit](../releaseaudit/README.md) 的完整原始面证据。`positions` 按作品帧排列，传入已解算的道具 SDK 世界位置。只支持原始扫掠已通过、接收者有意落空、交接前有明确短暂间隙的情况。求解失败会拒绝，成功仍需原始顶点全量复核。

## 解法与验证界限

1. 由接触分期自动找出持有间隙。默认目标 1.4 毫米，移动帧要留出 0.35 毫米保守余量，最大平移 4 毫米，前后各约 1/12 秒渐变。原本低于该余量的帧保持不动。初始曲线沿实测最近点方向，在位移及一至三阶差分的二次代价下做有界求解。
2. 原间隙减去平移长度给出平移后间隙的下界。原最近点配对在平移后的距离给出上界。交替投影同时限制这两个量、其他手的净空、与初始平滑位移的偏离和物件位置差分峰值。不能收敛就不发预览。写入单精度坐标后再次计算面间距离。
3. [原始线性扫掠代码](../sweep/Linear.cs) 和 `SweepStream.cs` 只在内存中读一帧网格。每件 52 帧、51 个区间、四手对实物与六组手间组合全部复查。两件整帧相交对数均为零，帧间按同顶点直线运动检查，均无相交或未决。改变的区间额外复算持有、接收、双手三组的近触与脱开阈值。没有实采播放器小数帧。没有复核衣袖、全身、其他道具或场景。
4. [镜像换位实测](~/Documents/ZaojingReview/CinePhysics-1213/core/project/holdfit/mirror-KsGKS9/)对同一组原始三角面反射、平移、重排四只手，并在更换演员与材质标识后重新计算方案。104 帧全部重新扫掠，无相交或未决，最大间隙差 0.000118 毫米。这是实测数据的合成变换，未让演员在新站位重新表演。

## 复现

在本目录执行。需要冻结的实测资料、Python 3.14、NumPy、SciPy、Node 24、.NET 10 SDK。制作影片另用 Pillow 和 FFmpeg。无需运行 Player。六项 Node 测试覆盖真实求解、倒序定位、撤销、镜像、未决拒绝及改包拒绝。

```powershell
$root = '~/Documents/ZaojingReview/CinePhysics-1213/core/project'
$area = "$root/holdfit"
$env:TEMP = $env:TMP = $env:MAP_DIST = $area
$env:OPENBLAS_NUM_THREADS = $env:OMP_NUM_THREADS = '1'
$env:HOLD_PROJECT = $root
$env:HOLD_JOB = 'check-RD4J1b'
$env:HOLD_MIRROR = 'mirror-KsGKS9'
node --single-threaded --test --test-isolation=none hold.test.mjs

# 全量重算会另建输出目录。
$job = node --single-threaded plan.mjs $root review-GEXRmn
python -B -X utf8 audit.py $job
$env:HOLD_JOB = Split-Path -Leaf $job
$mirror = node --single-threaded mirror.mjs $root $env:HOLD_JOB
python -B -X utf8 mirror.py $job $mirror
node --single-threaded report.mjs $job $mirror
python -B -X utf8 digits.py $job
$env:HOLD_MIRROR = Split-Path -Leaf $mirror
node --single-threaded --test --test-isolation=none hold.test.mjs
python -B -X utf8 movie.py $job
```
