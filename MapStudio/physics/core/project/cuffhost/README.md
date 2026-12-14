# 退手时复核袖边、手套和腕点

只允许在已有的 [肩带跟随轨](../clavicle/) 上，按 [同一作品的袖口测量](../cufffit/) 调整递出方的上臂和前臂轴向旋转。按右手系世界坐标输入轴角，单位弧度，每段限制一度。写回前按 X 轴反射换算旋转方向。原轨必须已经进入交接后的肩带跟随时段。跨件、缺帧、二次套用或交接帧修改一律拒绝。

```js
import {prepare} from './index.mjs'
const preview = await prepare(originalPack, twistBytes)
// 先对照 changed 列出的作品帧。用户确认后仅把 preview.bytes 另存为新包。
```

不变更原文件，不更换 EX3 读取器。独立副本实测通过移除、撤销、重做、失效保护、另存、重开和反向回拖。播放器在受控 CPU 副本运行。没有安装到公用播放器。项目保留作者原版、肩带前版、此版的摘要与影片，适合检查退手曲线和局部袖口，无法消除套层原有的交叠。

## 实测

罗盘调整第 28 到 31 帧，杯子第 28 到 34 帧，均为 52 帧，每秒 24 帧。与上一版相比，四只手相互以及手与物品之间的整帧和线性帧间相交、未决均为零。接收者、物品位姿和归属保持不变。腕点最多偏移 0.000191 毫米。服装单独核对，四腕缝相交面片对分别由 11992 降为 11986、10460 降为 10456。按材质组分帧无增加，按实际面号仍有 6 对和 1 对新组合，另有 51902、45410 对边界未决。这些数字不代表穿入距离。完整测量与假设见 [独立核验](../cufffit/README.md)。

## 复现

MapStudio/physics 下运行。$p 指向私有 CinePhysics-1213/core/project，依赖、隔离和只读保护沿用 [肩带轨流程](../clavicle/README.md)。重跑时替换随机目录。只核对证据可直接运行测试与 verify。

```powershell
$env:SWIVEL_HOME=$p
$src='core/project/cuffhost'
$c="$p/cuffhost"
$b="$p/clavicle/host-3ger8pzi"
$r="$p/clavicle/series-46m520fl/report-8euxjgwh"
$t="$c/host-m9ty0g_f"
node --test "$src/pose.test.mjs"
python -B "$src/player.py" verify host-m9ty0g_f
node "$src/build.mjs" $p residual-hwwfbu9h
python -B "$src/player.py" build-xBtghw play-2552dxtt
python -B "$src/comparehost.py" $t $c "$p/exchangehost/host-i402lsz1" $b "$p/exchangecheck/report-ysqnhh_f" $r
python -B "$src/surface.py" $b $t $c
python -B core/project/armcover/summary.py "$c/verify-23a40170e8"
python -B core/project/palmcheck/check.py "$c/surface-eeaf1c4124" $r "$c/series-rq37gk9z/report-zzpin3pb"
```

证据位于 cuffhost/series-rq37gk9z。source-0phovtda 对照作者原作，parent-y0w1dcm7 对照肩带版。正反原速共 8 段，416 帧全部播完，没有报告掉帧。手部材质记录在 surface-eeaf1c4124/checked-7fcn7_d2，手臂组在 verify-23a40170e8/review-e_m6ie1e。影片为实际骨架和最终手面离线绘制，不能用来评判成片着色。
