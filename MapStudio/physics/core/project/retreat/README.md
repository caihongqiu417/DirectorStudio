# 交接落空后收回接收手

[罗盘三键副本](~/Documents/ZaojingReview/CinePhysics-1213/core/project/retreat/copy-1jturM/0.directorpack) · [杯子三键副本](~/Documents/ZaojingReview/CinePhysics-1213/core/project/retreat/copy-1jturM/1.directorpack) · [正面原速](~/Documents/ZaojingReview/CinePhysics-1213/core/project/retreat/film-irzyngzg/front.mp4) · [反面原速](~/Documents/ZaojingReview/CinePhysics-1213/core/project/retreat/film-irzyngzg/back.mp4)

两片各 104 帧，24 fps。先看罗盘，再看杯子。上排为原生[换角罗盘](~/Documents/ZaojingReview/CinePhysics-1213/core/project/handle/copy-EfARAE/0.directorpack)和[换角杯子](~/Documents/ZaojingReview/CinePhysics-1213/core/project/handle/copy-f5VPzp/1.directorpack)，下排为只给接收者左臂追加三条姿势键的副本。固定全身骨架、左臂俯视和掌心特写都来自实际播放器逐帧采样，前后采用相同机位。画面由 CPU 重绘，手指颜色仅用于核对网格。成片光照、衣料和镜头遮挡未采集。

**适合接收者另一只手没有固定任务的镜头。** 三键版修正了退手时的主要弯腕与急转，也带动了身体和空着的另一只手。若演员同时扶着桌面、牵着人，或动作要求严格踩点，请保留换角版或先复核这些接触。

## 同帧对照

数字顺序为普通版 → 换角版 → 三键版。普通版取 [exact480 罗盘](~/Documents/ZaojingReview/CinePhysics-1213/core/project/landing/player-IRtCEI/0-landing.directorpack)和[杯子](~/Documents/ZaojingReview/CinePhysics-1213/core/project/landing/player-IRtCEI/1-landing.directorpack)。腕弯量肘到腕与腕到中指根两向量的夹角。两种腕转量相邻帧四元数夹角，分别用世界姿态和相对前臂姿态。

| 接收者左臂 | 罗盘 | 杯子 |
|---|---:|---:|
| F28 腕弯 | 51.84° → 56.95° → 44.58° | 55.59° → 67.24° → 51.16° |
| F28 世界腕转 | 13.63° → 13.36° → 12.78° | 14.39° → 14.01° → 13.48° |
| F28 相对腕转 | 10.48° → 12.49° → 9.18° | 11.92° → 14.20° → 10.78° |
| F29 腕弯 | 46.48° → 55.56° → 42.56° | 50.33° → 64.12° → 46.57° |
| F29 世界腕转 | 31.64° → 30.62° → 29.74° | 31.60° → 30.77° → 30.28° |
| F29 相对腕转 | 27.01° → 31.53° → 22.99° | 28.78° → 33.56° → 25.96° |
| F30 世界腕转 | 39.96° → 39.30° → 38.80° | 39.85° → 40.02° → 38.85° |

F28–30 每帧三项都低于普通版各自读数。动作并没有在每帧都更慢。三键让腕部提早转动，F26 世界腕转由换角版 0.45° 和 0.50° 升至 2.87° 和 3.45°。F31 世界腕转 34.67° 和 35.20°，略高于普通版的 33.78° 和 34.09°。F24 原姿保留，递出者腕弯仍为 75.20° 和 63.69°。F36 手指突开属于另一个问题，本次没有叠加外部缓出。

### 一起移动的部位

[罗盘全身逐帧](~/Documents/ZaojingReview/CinePhysics-1213/core/project/retreat/body-_g3fss0s/0.json) · [杯子全身逐帧](~/Documents/ZaojingReview/CinePhysics-1213/core/project/retreat/body-_g3fss0s/1.json)

原生交接求解根据肩位重新计算朝向与重心。以下为三键版相对换角版的最大世界位移。它们表明两版动作有差异，不能解释成支撑脚在地面上的滑动距离。

| 接收者部位 | 罗盘 | 杯子 |
|---|---:|---:|
| 空着的右腕 | 10.09 mm，转差 0.58° | 15.00 mm，转差 0.83° |
| 骨盆 | 11.33 mm | 16.77 mm |
| 左脚 | 8.92 mm | 13.55 mm |
| 右脚 | 小于 0.001 mm | 小于 0.001 mm |
| 头部 | 15.09 mm | 22.15 mm |

## 实采和失败记录

- [罗盘逐帧审计](~/Documents/ZaojingReview/CinePhysics-1213/core/project/retreat/audit-8xd6thc9/0.json)与[杯子逐帧审计](~/Documents/ZaojingReview/CinePhysics-1213/core/project/retreat/audit-8xd6thc9/1.json)分别含普通版、换角版、三键版的四手姿态、掌垫和最近手面距离。F29 左手距实物最近面分别为 33.87 和 34.53 mm，仍是明确的落空。
- 原生工程通过现有解析器、素材校验和原有交接求解重开。每件 52 帧正序和倒序重算。F0–24 及 F35–51 的完整状态和几何摘要与换角版逐字节一致。整段给方两手、道具三角面逐组核对一致，给方 48 个已绑定骨的世界位置、世界及局部旋转也逐帧一致。变化仅在 F25–34 的接收者。道具烘焙、持有时序、松手和落地没有改写。
- 每件实测整帧和 51 个相邻区间，四手对道具与六组异手组合均无相交或未决。区间检查沿用[顶点线性扫掠](../sweep/README.md)，未在播放器采到小数帧。未检查袖口、身体、自碰或接收者与场景其他物体。世界采样来自首尾各自重复求解的隔离 CPU Player，正式客户端没有修改。
- [淘汰的姿势键和逐帧读数](~/Documents/ZaojingReview/CinePhysics-1213/core/project/retreat/audit-8xd6thc9/rejected.json)保留了反例。罗盘有一组 F29 相对腕转升至 43.49°，杯子一组 F29 腕弯达 135.35°，F30 相对腕转达 101.63°。这些试验在动作筛选时淘汰，未导出或通过网格检查。[不写肩键对照](~/Documents/ZaojingReview/CinePhysics-1213/core/project/retreat/distal-qsb6kkf_/scores.json)里杯子 F28 最低 57.69°，高于普通版的 55.59°。该对照是有限组候选，不能断言所有固定肩位的方案都做不到。

## 主机接入

[retreat.mjs](./retreat.mjs) 读取[本轮修改内容](~/Documents/ZaojingReview/CinePhysics-1213/core/project/retreat/copy-1jturM/report.json)和[可信审计摘要](~/Documents/ZaojingReview/CinePhysics-1213/core/project/retreat/audit-8xd6thc9/report.json)。两者按同一作品编号取对应项。输入必须是这次的原生换角副本，项目、演员或手臂换绑后重新采样。宿主需独立保存和核对可信的审计结果。

```js
import {previewRetreat, reviewedRetreatCopy, undoRetreat} from './retreat.mjs'

const draft = previewRetreat(doc, plan.edit)
// 显示两个方案，用户确认后才另存。保留原始字节供撤销。
const copied = await reviewedRetreatCopy(originalBytes, plan, audit)
const restored = await undoRetreat(copied, originalBytes, plan)
```

`edit` 包含 `cueId, actor, side, keys`。每条键为原生 `ActorPoseKey`，仅在接收者的指定手臂使用标准缓入缓出。三条键可分别调整和删除。只读预览返回工程克隆。另存核对源包与重新生成副本的 SHA-256，撤销时拒绝覆盖后续改编。当前示例使用一个落空交接、随手旋转的无穿戴道具，沿用换角版原生单精度欧拉角。试验接口 `trialCopy` 仅供宿主在隔离区做实际回放和验证。

### 工作台用实采骨骼

[核验摘要及逐帧签名](~/Documents/ZaojingReview/CinePhysics-1213/core/project/retreat/world-1opy8km6/verified.json) · [罗盘 SDK 数据](~/Documents/ZaojingReview/CinePhysics-1213/core/project/retreat/world-1opy8km6/0.actors.json) · [杯子 SDK 数据](~/Documents/ZaojingReview/CinePhysics-1213/core/project/retreat/world-1opy8km6/1.actors.json) · [罗盘原生世界数据](~/Documents/ZaojingReview/CinePhysics-1213/core/project/retreat/world-1opy8km6/0.world.json) · [杯子原生世界数据](~/Documents/ZaojingReview/CinePhysics-1213/core/project/retreat/world-1opy8km6/1.world.json)

沿用 [World.cs](../anglecapture/World.cs) 和 [convert](../anglecapture/verify.py)。每件 52 帧，两位演员分别返回 48 和 51 根已绑定骨。世界数据保留 Unity 米制、Y 向上及四元数 `x,y,z,w`，每骨含 `name,source,position,rotation,localRotation`。SDK 位置为 `[-x,y,z]`，腕旋转为 `[x,-y,-z,w]`。同目录 `*.digits.json` 供应左右手指骨位置。给方左无名指链原绑定缺失，保留空值。手部的姿态和整帧蒙皮摘要与独立三键实采逐字节一致。

## 方法和复测

以作品实际交接帧到最后持有帧为窗口。对肩、上臂、前臂与手的三个轴分别施加正负 2°，测中央差分。把前一帧的旋转增量换算到当前帧再求相邻转角。用有界最小二乘在不同缓动窗口拟合普通版的腕弯和角速度，同时约束腕、肘和掌心运动。首轮挑连续的单键，在其附近重新实测正负 1°，再作第二次拟合。选取普通版相对腕转峰值及其两侧帧，逐项比较原生回读并检查整段峰值。满足要求后优先少键，再重新开包检查实际网格。算法没有按道具名、演员名或绝对帧号分支。

仓库根运行以下命令复核现存记录，8 项测试通过。无需重新启动播放器。

```powershell
$p = 'MapStudio/physics/core/project/retreat'
$env:TEMP = $env:TMP = $env:MAP_DIST = "$HOME/Documents/ZaojingReview/CinePhysics-1213/core/project/retreat"
node --single-threaded --test --test-isolation=none "$p/retreat.test.mjs"
python -B -X utf8 "$p/world.py" world-1opy8km6
python -B -X utf8 "$p/audit.py" pair-pijsasio trial-wsh7a864
```

完整重跑需已有 Node 工程依赖、Python 3.14、NumPy、SciPy、Pillow、FFmpeg、.NET 及本机冻结的 CPU Player。以下使用本轮目录名展示输入。重跑时替换为前一步打印的新目录，每步都另存。已有 `private-yd5ocosk` 可以复用。大体积三角数据按件无损压缩，解压核对原字节 SHA-256 后才释放私有临时流。单件完整蒙皮正倒序约 37 秒，两件全身世界坐标复采约 105 秒。这些时间包含读回，不能当成互动预览性能。

```powershell
python -B -X utf8 "$p/lab.py" private-yd5ocosk
python -B -X utf8 "$p/solver.py" sample-adahrd_7
python -B -X utf8 "$p/recenter.py" trial-wsh7a864
python -B -X utf8 "$p/improve.py" local-n7teh_gp
node --single-threaded "$p/save.mjs" refined-0_oz6i1e
python -B -X utf8 "$p/capture.py" private-yd5ocosk copy-1jturM
python -B -X utf8 "$p/audit.py" pair-pijsasio trial-wsh7a864
python -B -X utf8 "$p/world.py" private-yd5ocosk audit-8xd6thc9
python -B -X utf8 "$p/fullbody.py" world-1opy8km6
python -B -X utf8 "$p/render.py" audit-8xd6thc9
python -B -X utf8 "$p/movie.py" views-hj1i_h5l world-1opy8km6
```
