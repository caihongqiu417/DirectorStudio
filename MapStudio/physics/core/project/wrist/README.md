# 交接帧折腕和肘部突变

[两视角原速](~/Documents/ZaojingReview/CinePhysics-1213/core/project/wrist/film-kwf7rykr/speed.mp4) · [局部四分之一速](~/Documents/ZaojingReview/CinePhysics-1213/core/project/wrist/film-kwf7rykr/slow.mp4) · [罗盘报告](~/Documents/ZaojingReview/CinePhysics-1213/core/project/wrist/audit-hqzfivdb/0.json) · [杯子报告](~/Documents/ZaojingReview/CinePhysics-1213/core/project/wrist/audit-hqzfivdb/1.json)

两份 `review10` 实测，原作取 `*-undo.directorpack`，落空尚未避让取 `copy-bJRbtJ`，交付落空版取 `*-avoid.directorpack`。均已核对包散列。F24 是这两件作品的交接帧。腕弯按肘→腕和腕→中指根的世界有向线段夹角测量，直臂顺腕约为 0°。世界腕转和相对前臂转角另用相邻帧四元数测量。视频只画手臂，腕后白线指向掌心。

| 给方腕弯 | 原作 | 落空尚未避让 | 交付落空版 | 新候选 |
|---|---:|---:|---:|---:|
| 罗盘 F24 | 97.71° | 111.15° | 111.15° | 85.59° |
| 杯子 F24 | 79.14° | 90.28° | 90.28° | 73.02° |

原作已出现折腕。落空版本同时将接方沿 Z 移动 0.2 米、明确落空并调整退手时长，不能将差异全部归给一个参数。先前的避让键没有加剧这里的腕弯。

## 原因与修正

私有 Player 在 `Assets/Runtime/StagePlayback.Contact.cs` 的 `Carry` 内记录了三个阶段。F24 身体及动作就位后两件的腕弯均为 7.9°。按 `ActorContact.cs` 中的 `TransferWrist` 对齐握面，随后用两骨 IK 放置手掌，达到 112.4°、100.4°。最终贴合手指和掌垫后为 111.15°、90.28°。肘的位置在贴合阶段出现短时跳转。F22→23、F24→25 罗盘肘移动 120.65、131.57 毫米，杯子为 78.84、99.92 毫米。

候选从实采寻找交接附近两次短时大幅肘移和小幅腕移。试验窗口为 0.2 秒，阈值分别为整臂长度的 12.5% 和 4%。按两边稳定帧的肘位插值，在给定肩腕位置和骨长确定的圆上取最近点。分别最小旋转上臂和前臂，再恢复手腕原世界朝向。只改 F23、F24。整条手臂一起绕肩腕轴旋转会带来额外扭转，未采用。

罗盘 F23–25 的相对腕转峰值由 31.20° 降至 6.35°，杯子由 23.80° 降至 5.32°，肘单帧位移峰值分别降至 4.64、4.27 毫米。实测腕位最大偏差小于 0.0002 毫米。道具位姿、持有者与另三手姿态读数不变。两件都实采 F20–27 并倒序复核。四手对道具和六组手间组合的整帧及七个线性扫掠区间均未发现相交或未决。F24 给方手面到道具最小间隙分别为 0.497、0.441 毫米。

**限制**　罗盘和杯子 F24 在保持肩、腕、手向和两段骨长不变时，最小腕弯约为 82.67°、71.12°。继续改善需要改变握面、走位或肩部动作。肘位置与原版最大差 135.85、102.61 毫米。未覆盖袖口、躯干和手臂之间的碰撞。没有把候选做成正式工程的原生姿势键，因为原生键先于交接求解，仍可能被覆盖。两段原速片的其他帧复用原轨，未另称完整新采样。

## 接入和撤销

使用 [罗盘覆盖层](~/Documents/ZaojingReview/CinePhysics-1213/core/project/wrist/read-5vzg1bhu/0.elbow.json) 或 [杯子覆盖层](~/Documents/ZaojingReview/CinePhysics-1213/core/project/wrist/read-5vzg1bhu/1.elbow.json)。每次先复原原动作并完成手掌约束，再取原始世界位置与世界四元数。当前计划使用 Unity 世界米和 `{x,y,z,w}`，其他宿主需把计划肘点与各骨骼统一到同一坐标系。

```js
import {sampleElbow} from './elbow.mjs'
const result = sampleElbow(plan, archiveSHA256, tick, {
  shoulder, elbow, wrist, shoulderRotation, forearmRotation, wristRotation
})
if (result) {
  setUpperArmWorld(result.shoulderRotation)
  setForearmWorld(result.forearmRotation)
  setWristWorld(result.wristRotation)
}
```

预览时独立叠加，撤销时禁用该层并重新采样。更改工程、骨长、站位后重新生成计划。实采由私有 C# 实施，JS 前臂朝向已与回读逐帧核对。

## 复现

运行需要原有私有 Player 构建环境、上轮 `gripcheck` 的实测缓存和扫掠工具。每次生成新目录，替换参数为上一步打印的实际目录名。总输出约 1.16 GB。

```powershell
$p = 'MapStudio/physics/core/project/wrist'
$env:TEMP = $env:TMP = $env:MAP_DIST = "$HOME/Documents/ZaojingReview/CinePhysics-1213/core/project/wrist"
python -B -X utf8 "$p/run_wrist.py"
python -B -X utf8 "$p/fit.py" engine-4rravice
python -B -X utf8 "$p/check.py" read-5vzg1bhu
python -B -X utf8 "$p/movie.py" audit-hqzfivdb
node --single-threaded --test --test-isolation=none "$p/elbow.test.mjs"
```

测试重跑时可通过 `WRIST_AUDIT` 指定新的审核目录名。两件实测的接口核对均通过。
