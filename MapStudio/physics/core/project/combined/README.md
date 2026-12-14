# 落地作品的肘位与松手联动

[正面原速](~/Documents/ZaojingReview/CinePhysics-1213/core/project/combined/film-zrhu1r95/front.mp4) · [反面原速](~/Documents/ZaojingReview/CinePhysics-1213/core/project/combined/film-zrhu1r95/reverse.mp4) · [罗盘工程](~/Documents/ZaojingReview/CinePhysics-1213/core/project/landing/player-IRtCEI/0-landing.directorpack) · [青釉杯工程](~/Documents/ZaojingReview/CinePhysics-1213/core/project/landing/player-IRtCEI/1-landing.directorpack)

两片都先演罗盘再演杯子，每件从 F0 到 F51，24 帧每秒。上排播放落地工程原样，下排同时调整给方肘位与松手。左为肩肘腕和掌心俯视，白圈标出给方右肘。中为四手与道具固定机位。右为原样掌心引导的同机位跟拍。手套、露指和道具由实际播放器逐帧取得三角面后在 CPU 上重绘，画面仅用于查动作，没有全身、灯光或成片镜头。

## 同一份工程，分别开启和撤销

两件输入都来自 `landing/player-IRtCEI` 的 exact480 落地包。每件重新读原始字节，按 SHA-256 校验工程和包内文件，在同一私有 Unity Player 内获取当前臂姿与指骨，再计算一份新轨道。保留原包。轨道以独立 JSON 预览，用新的进程关闭轨道再回放以检查撤销。公开版播放器需要接入下面的宿主调用，单独打开原包只播放原有动作。

| 给方右手 | 罗盘原样 → 联动 | 青釉杯原样 → 联动 |
|---|---:|---:|
| F24 腕弯 | 111.15° → 85.59° | 90.28° → 73.02° |
| F23–25 肘部最大单帧位移 | 131.57 → 4.64 mm | 99.92 → 4.27 mm |
| F23–25 相对前臂最大单帧腕转 | 31.20° → 6.35° | 23.80° → 5.32° |
| F23–25 世界最大单帧腕转 | 2.07° → 2.07° | 1.77° → 1.77° |
| F24 掌垫到物面 | 1.75 → 1.37 mm | 1.45 → 1.28 mm |
| F24 手套和手指到物面的最近距离 | 0.50 → 0.50 mm | 0.49 → 0.44 mm |
| F35 最后持有，掌垫到物面 | 1.93 mm，未变 | 7.46 mm，未变 |
| F35 最后持有，最近手套面到物面 | 0.41 mm，未变 | 0.65 mm，未变 |
| F36 松手，指面最大单帧位移 | 77.08 → 5.88 mm | 77.08 → 5.88 mm |
| F36–41 指面最大单帧位移峰值 | 77.08 → 17.28 mm | 77.08 → 17.28 mm |
| F48 最低实物顶点相对地面 | +4.039 mm，未变 | +3.273 mm，未变 |

腕弯量肘→腕和腕→中指根的夹角，世界转角与相对前臂的转角分别对相邻帧四元数测量。指面位移取逐顶点的世界距离，含整只手的移动。F48 随手臂收回仍有约 147 mm，这次没有改动。F24 罗盘仍明显弯腕。F35 食指离罗盘和杯子的最近距离分别为 37.58 和 24.49 mm，近接触主要在手套。不能从最近面推断出稳定夹持。

- [审核总表](~/Documents/ZaojingReview/CinePhysics-1213/core/project/combined/audit-jzi488tp/report.json)、[罗盘逐帧](~/Documents/ZaojingReview/CinePhysics-1213/core/project/combined/audit-jzi488tp/0.json)、[杯子逐帧](~/Documents/ZaojingReview/CinePhysics-1213/core/project/combined/audit-jzi488tp/1.json)。每件只有 F23、F24 和 F36–40 的给方右手网格改变。腕部世界位置与原样的最大差值小于 0.00014 mm，世界朝向差小于 0.000013°。另三手与道具所有三角顶点逐帧相同。撤销后逐件完整状态和二进制网格摘要与原样相同。
- 原样、联动和撤销分别在正序后倒序重采每件全部 52 帧。核对四手、掌垫、肩肘腕、给方指骨、道具和整帧几何摘要。原样和联动各核对每件四手对道具、六组异手对共 51 个区间，无相交或未决。见 [罗盘扫掠](~/Documents/ZaojingReview/CinePhysics-1213/core/project/combined/audit-jzi488tp/0.both.sweep.json)、[杯子扫掠](~/Documents/ZaojingReview/CinePhysics-1213/core/project/combined/audit-jzi488tp/1.both.sweep.json) 和同目录 `*.distance.json`。
- 沿用[帧间扫掠的方法和误差边界](../sweep/README.md)。整帧来自 24 fps 作品。帧间假定同一顶点走直线，实际骨骼子帧未采样。exact480 是输入落地模拟的来源。F48 记录该整帧高度，不能据此判定碰地的子帧时刻。未检测同手自碰、袖口、躯干及软组织。

## 宿主接入

[layer.mjs](./layer.mjs) 只依赖本地[肘位](../wrist/elbow.mjs)与[指骨缓出](../gripcheck/release.mjs)的纯函数。读取当前工程字节后，取真实 SHA-256、当前交接事件和当前角色绑定。不要从保存的轨道反填工程身份。以下适用于已经确认落空且松手后无新接手动作的一次交接。

```js
import {captureCombined, sampleCombined} from './layer.mjs'
import {readPack} from '../pack.mjs'

const {signature, doc} = await readPack(packageBytes)
const cue = doc.handoffs[0]
const identity = {
  copy: signature, actor: cue.giver, side: cue.giverHand, cueId: cue.id,
  fps: doc.fps, duration: doc.duration, exchange: cue.frame, lastHeld: cue.carryEnd - 1
}
const plan = captureCombined({...identity, samples, seconds: 0.25})
const pose = sampleCombined(plan, identity, samples[tick], {enabled, occupied})
if (pose?.armActive) host.setWorldArm(pose.arm)
if (pose?.fingers.active) host.setLocalJoints(pose.fingers.joints)
```

1. 每次先恢复当前作品帧原动作并求完已有交接和握持约束。取整段 `samples[tick] = {tick, arm, axisPoint, fingers}`。`arm` 含肩肘腕的世界位置 `shoulder, elbow, wrist` 与上臂、前臂、手的世界旋转 `shoulderRotation, forearmRotation, wristRotation`。位置为米，统一正交坐标，四元数为 `{x,y,z,w}`，Hamilton 乘法。`axisPoint` 取中指根。此处先用经逐帧校准的共线掌心，再从实际中指根复核。指骨 `fingers.joints` 含稳定的 `id`、同一父骨下握持前的 `raw` 和实求后的 `rotation`。
2. `captureCombined` 寻找交接附近 0.2 秒内两次肘部位移大于臂长 12.5% 而腕移小于臂长 4% 的突变。将邻近稳定肘位插值投到肩腕和骨长确定的圆上，只接受腕弯改善的目标。松手按最后持有时指骨局部偏差在四分之一秒内缓出。具体帧号由采样决定。
3. 将 `cine/arm-layer@1` 作为可删除的独立预览保存。每次播放先求原姿，按肩、肘、手依次写入世界旋转，再写指骨局部旋转，最后蒙皮。`enabled:false` 时无覆盖。`occupied:true` 跳过旧松手通道，若新动作接管应从该帧起停用。工程、动作、绑定、帧率或缓出时机变化后重新采样。源包摘要只能确认工程字节，宿主还要核对实际骨骼和求解后姿态。已展开的轨道和实测姿态必须同时匹配，详见 [Combined.cs](./Combined.cs)。
4. [生成记录](~/Documents/ZaojingReview/CinePhysics-1213/core/project/combined/tracks-B3WOeg/report.json) 绑定 `*.layer.json`、逐帧展开的 `*.combined.json` 与原始实采。`prepare.mjs` 为两人单次落空示例，其余场景由宿主选择事件及手部占用时段。SDK 不负责检测下一次接手。

### 工作台直接显示指骨

[罗盘主手坐标](~/Documents/ZaojingReview/CinePhysics-1213/core/project/combined/digits-wbcotl59/0.joints.json) · [杯子主手坐标](~/Documents/ZaojingReview/CinePhysics-1213/core/project/combined/digits-wbcotl59/1.joints.json) · [摘要与误差](~/Documents/ZaojingReview/CinePhysics-1213/core/project/combined/digits-wbcotl59/report.json)

由另一隔离副本实读给方主手每根 `Transform.position`，每件 52 帧 × 15 根，Unity 世界米，Y 向上，保留原手性。坐标文件 `cine/world-digits@1` 带 `copy,track,layer,actor,side,fps,duration,frames`。每帧 `{tick,joints:[{id,x,y,z}]}`，编号 `0.0` 至 `4.2`，依次拇、食、中、无名、小指，点后 0 为根、1 为中节、2 为远节。远节为关节原点，指尖皮肤另看网格。使用前核对工程及联合轨道摘要。该组正倒序指骨相同，含实采网格摘要的状态文件与联合版本逐字节相同。以 `2.0` 反算的腕弯与播放器记录差异小于 0.000082°。

## 复测

从仓库根在 PowerShell 运行。现存记录可直接复核，11 项含错包拒绝、换位、撤销及指骨回读。

```powershell
$p = 'MapStudio/physics/core/project/combined'
$env:TEMP = $env:TMP = $env:MAP_DIST = "$HOME/Documents/ZaojingReview/CinePhysics-1213/core/project/combined"
node --single-threaded --test --test-isolation=none "$p/layer.test.mjs"
```

若需重采，命令每步新建随机目录。下面用本轮目录名展示各步骤的输入。重跑时把输入换成上一步新打印的目录名，另设 `COMBINED_AUDIT` 和 `COMBINED_DIGITS` 指向新审计、指骨目录的短名再测。

```powershell
python -B -X utf8 "$p/player.py" before
node --single-threaded "$p/prepare.mjs" before-t3g6pvkq
python -B -X utf8 "$p/player.py" both private-wapinqvd tracks-B3WOeg
python -B -X utf8 "$p/player.py" undo private-wapinqvd
python -B -X utf8 "$p/inspect_take.py" before-t3g6pvkq both-2z1ihbh5 undo-6zt_g9ok
python -B -X utf8 "$p/movie.py" audit-jzi488tp
python -B -X utf8 "$p/digits.py" audit-jzi488tp
```

采集脚本针对本地冻结的 `gripcheck/engine-k7wp7wih`、Unity 6.2 私有 CPU Player、`gripcheck/surface-qwmolubf` 的距离和扫掠工具及 `gripcheck/views-3zxu75yd` 的网格绘制器。另需工程已有 Node 依赖、Python 3.11+、NumPy、Pillow、.NET 和 FFmpeg。只在新私有目录编译与运行。原样、联动、撤销三次播放器作业各含双包正倒序，耗时约 150、84、116 秒，含编解包与读回。主流程含视频用盘 3.38 GB，另采世界指骨含编译副本新增约 0.95 GB，播放器用时 221 秒。采集时间不能换算为实际预览帧率。
