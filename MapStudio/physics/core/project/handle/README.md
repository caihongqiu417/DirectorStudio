# 交接时改握面朝向和肩位

[正面原速](~/Documents/ZaojingReview/CinePhysics-1213/core/project/handle/film-9yx483qz/front.mp4) · [反面原速](~/Documents/ZaojingReview/CinePhysics-1213/core/project/handle/film-9yx483qz/back.mp4) · [罗盘可编辑副本](~/Documents/ZaojingReview/CinePhysics-1213/core/project/handle/copy-EfARAE/0.directorpack) · [杯子可编辑副本](~/Documents/ZaojingReview/CinePhysics-1213/core/project/handle/copy-f5VPzp/1.directorpack)

**适合给导演多一个选择。** 递出者的腕弯和肘部跳动减小了，代价是道具展示方向改变约 20°，接收者在 F28–29 退手时弯腕和转腕加大。罗盘仍有 75° 腕弯。杯子 F30 的位置比原作偏 60.17 mm。要保留原来的构图、道具朝向或退手表演时请继续用原版。

两片都先演罗盘再演杯子，每件 F0–51，共 104 帧，24 fps。上排为 [罗盘原版](~/Documents/ZaojingReview/CinePhysics-1213/core/project/landing/player-IRtCEI/0-landing.directorpack) 和 [杯子原版](~/Documents/ZaojingReview/CinePhysics-1213/core/project/landing/player-IRtCEI/1-landing.directorpack)，下排为副本。左列俯视实际肩肘腕和掌心，中列固定机位看四手与道具，右列沿同一条原版掌心路径看手指。三角面出自隔离 Unity CPU 播放器最后一次蒙皮，颜色按材料及手指分组。仅作动作调试，未采全身、成片灯光或运镜。

## 实测与边界

[罗盘逐帧对照](~/Documents/ZaojingReview/CinePhysics-1213/core/project/handle/audit-qw1otwbf/0.json) · [杯子逐帧对照](~/Documents/ZaojingReview/CinePhysics-1213/core/project/handle/audit-yl7h4_mg/1.json) · [罗盘修改内容](~/Documents/ZaojingReview/CinePhysics-1213/core/project/handle/copy-EfARAE/report.json) · [杯子修改内容](~/Documents/ZaojingReview/CinePhysics-1213/core/project/handle/copy-f5VPzp/report.json)

| 对照项目 | 罗盘原版 → 副本 | 杯子原版 → 副本 |
|---|---:|---:|
| F24 递出腕弯 | 111.15° → 75.20° | 90.28° → 63.69° |
| F24 接收腕弯 | 48.51° → 51.87° | 51.09° → 60.71° |
| F24 递出掌垫到物面 | 1.75 → 1.16 mm | 1.45 → 1.22 mm |
| F24 递出手套和指面到道具最近距离 | 0.497 → 0.497 mm | 0.491 → 0.494 mm |
| F24 道具位置差与朝向差 | 21.01 mm、21.05° | 16.92 mm、20.00° |
| 持有段递出肘部最大单帧位移 | 131.57 → 81.57 mm | 99.92 → 59.09 mm |
| 持有段递出世界腕转峰值 | 13.90° → 12.21° | 13.04° → 11.06° |
| 持有段递出相对前臂腕转峰值 | 31.20° → 19.19° | 23.80° → 13.95° |
| F28 接收腕弯峰值 | 51.84° → 56.95° | 55.59° → 67.24° |
| F29 接收相对前臂腕转峰值 | 27.01° → 31.53° | 28.78° → 33.57° |
| F34 道具位置差与朝向差 | 0.498 mm、0.472° | 0.584 mm、0.469° |
| F35 最后持有时道具位置差与朝向差 | 0.000060 mm、0.000108° | 0.000120 mm、0.000013° |
| F48 实测最低顶点 | +4.039 mm，未变 | +3.273 mm，未变 |

腕弯按肘→腕和腕→中指根两向量夹角计算。腕转指相邻帧四元数转角。持有段为 F0–35。F35 递出手最近面距离仍约 0.41 和 0.65 mm，掌垫到物面分别约 1.93 和 7.46 mm。最近接触在手套，不能据此推断出稳定夹持。

- 两件副本都是原生工程字段，播放器沿原有导入、校验、交接、手指约束和蒙皮逻辑重开。实际验证用增加只读采样入口的私有 Player。正式画面程序未启动。两件分别正序及倒序重算全部帧，核对肩肘腕、掌垫、指骨和四手与物体三角面摘要。各自 51 段、四组手物及六组异手组合均无相交或未决。帧间按[线性三角扫掠](../sweep/README.md)推断，未实采非整数帧。袖口、躯干和同手自碰不在范围内。
- 按原版相同顺序先开罗盘再开杯子时，F36–51 骨架、指骨、道具及几何摘要全部相同。[杯子单独冷启动](~/Documents/ZaojingReview/CinePhysics-1213/core/project/handle/precision-uux976fc/1.json)时，骨骼与道具数据相同，手部蒙皮逐顶点最大差 0.000731 mm。[相同加载顺序](~/Documents/ZaojingReview/CinePhysics-1213/core/project/handle/precision-2mk_drg7/1.json)复测该差值为零。两轮均未发现相交。
- F34 仍有差异，离手前速度未完全复原。保留已烘焙的离手和落地关键帧，未重新生成物理解。此轮没有应用外部肘位及指骨缓出，F36 手指突开仍存在。旧外部轨道与旧包摘要绑定，需要对新包重新采样。

## 原生改了什么

冻结播放器源码在 [私有运行时](~/Documents/ZaojingReview/CinePhysics-1213/core/project/combined/private-wapinqvd/sources/Runtime)。`StagePlayback.HandGrip.cs` 的 `TransferSurfacePoint` 优先用道具接点的局部位置和法线。只改交接片段内的备用法线可能无效。`StagePlayback.Contact.cs` 的 `EvaluateExchange` 从道具作者旋转取得展示角，`Carry` 用当帧手腕、交接时腕向和展示角求持有姿态。`ActorPoseRig.cs` 先叠加姿势键，再由交接约束和手指贴面重新求解。

两件原生副本都只调整道具 `rotation`，保留接点、交接事件、原姿势和道具的全部运动键。杯子额外添加两条 `ActorPoseKey`。接收者左肩与左手在接近时稍让，F24 回零。递出者右肩在退手时送出，F34 回零。两条键均能单独删除。通用搜索从交接帧、作品帧率和实际持有期确定窗口，依据接点法线构造切平面，测试展示角和两人姿势。对末次持有时测得的当前世界旋转 q 和目标 q₀，将展示朝向 Q 更新为 `Q × inverse(q) × q₀`。每次重新求解，并同时复核位置。世界米，Y 向上，局部角度使用 Unity Euler 度数，四元数为 Hamilton 乘法、实部在末位。

### 不可采用的试验

- [直接改握点和法线](~/Documents/ZaojingReview/CinePhysics-1213/core/project/handle/scan-abkb_o9j/run.json)共 66 组。握点上下或前后挪 6 mm，只改善不到半度。直接改握面得到 84.23° 和 69.40°，F35 道具却偏 15.22 和 23.63 mm，朝向偏 17.25° 和 15.55°。
- [追求最小给方腕弯](~/Documents/ZaojingReview/CinePhysics-1213/core/project/handle/audit-gp5c_n_f/report.json)的两件副本可到 32.46° 和 33.30°，两件都在 F18→22、F27→30 出现接收手对物及两手相交。[下一版杯子](~/Documents/ZaojingReview/CinePhysics-1213/core/project/handle/audit-qw1otwbf/1.json)仍有 F19→21 接收手与杯身相交。**不能用 `copy-EfARAE/1.directorpack`。** 该目录仅第 0 件通过。
- [两人肩腕扫描](~/Documents/ZaojingReview/CinePhysics-1213/core/project/handle/route-cul9wpgl/clearance.json)中，过大姿势偏移会把接收腕弯推到 150° 以上。腕部局部网格随当前骨架作刚性近似，仅用于淘汰候选。前述失败杯子在快速筛选中曾显示约 7 mm 余量。最终放行只认导出副本实采的整帧和扫掠结果。

## 宿主接入

[rotation.mjs](./rotation.mjs) 接收当前工程及宿主独立保存的核验记录。适用于单道具一次明确落空、按手腕转动、指定了给方掌面接点、没有其他穿戴或活动烘焙控制的情形。示例中的 plan 为对应副本 `report.json` 里的一项，audit 为相应的单件逐帧报告。不得从待导入包直接信任一份自报通过的记录。

```js
import {previewAngle, reviewedAngleCopy, undoAngle} from './rotation.mjs'

const draft = previewAngle(doc, plan.edit)
// 用户确认后才导出，保留 originalBytes 以撤销
const copy = await reviewedAngleCopy(originalBytes, plan, audit)
const original = await undoAngle(copy, originalBytes, plan)
```

自行接入新工程时，可调用 `balanceAngle(doc,{cueId,axis,angle},sample)`。sample 接收新文档和作品帧，返回原生求解后的道具世界 `{position,rotation}`。返回值包括 `edit` 和末次持有误差。可在 `edit.poses` 与 `edit.receiver` 中分别提供给方与接收方的肩腕键。用 `angleCopy` 制作隔离试验件后，重新检查实际骨架、动作和全部手部表面，再保存通过的摘要。角度收敛只说明末次姿态匹配。

## 复测

以仓库根为工作目录，现存资料可直接执行测试。实测 9 项通过。重跑采集会创建随机新目录，以下为本机实录参数。已有 `.zst` 文件是对原始字节先压缩、解压逐字节核对 SHA-256 后保留的版本，核验和制片脚本都可直接读取。C 盘当前保留约 2.59 GB。完整重采需另留临时空间。

```powershell
$p = 'MapStudio/physics/core/project/handle'
$env:TEMP = $env:TMP = $env:MAP_DIST = "$HOME/Documents/ZaojingReview/CinePhysics-1213/core/project/handle"
node --single-threaded --test --test-isolation=none "$p/rotation.test.mjs"
python -B -X utf8 "$p/verify.py" mesh-6a703u4_ copy-EfARAE
python -B -X utf8 "$p/verify.py" mesh-4z90ptfl copy-f5VPzp
```

完整搜索依赖工程已有的 Node 库、Python 3.14、SciPy、NumPy、Pillow、.NET、FFmpeg 以及本机冻结的 Unity 6.2 CPU 播放器。以下步骤按需独立重跑。第二次导出只取杯子。播放器只在 handle 私有副本运行，关闭图形和 GPU 蒙皮。两包同进程耗时约 59 秒，单独测杯子约 37 秒，包括完整倒序和网格读回。

```powershell
python -B -X utf8 "$p/arc.py" engine-2ezgsx0x control-djg0pnjb
node --single-threaded "$p/select.mjs" route-cul9wpgl 0 route-cul9wpgl 1
$env:HANDLE_ONLY = '1'
node --single-threaded "$p/select.mjs" route-cul9wpgl 2
Remove-Item Env:HANDLE_ONLY
python -B -X utf8 "$p/mesh.py" engine-2ezgsx0x copy-EfARAE
python -B -X utf8 "$p/mesh.py" engine-2ezgsx0x copy-f5VPzp --warmup
python -B -X utf8 "$p/film.py" audit-qw1otwbf audit-yl7h4_mg
```
