# 松手时手指为什么突然张开

[同机位原速](~/Documents/ZaojingReview/CinePhysics-1213/core/project/gripcheck/film-uil597ki/front.mp4) · [反面原速](~/Documents/ZaojingReview/CinePhysics-1213/core/project/gripcheck/film-uil597ki/back.mp4) · [局部半速](~/Documents/ZaojingReview/CinePhysics-1213/core/project/gripcheck/film-uil597ki/half.mp4) · [杯子 F36](~/Documents/ZaojingReview/CinePhysics-1213/core/project/gripcheck/film-uil597ki/1-view0-F36.png)

左列为原工程，右列为私有 Player 读取 SDK 输出后的实采。罗盘和杯子各 52 帧，24 fps，正反面各 104 帧。下排按拇、食、中、环、小指分色，显示最终蒙皮网格。上排使用已核对的同一身体骨架，两列四手和道具分别实采。保留原有 [罗盘工程](~/Documents/ZaojingReview/CinePhysics-1213/core/project/review09/0-avoid.directorpack) 和 [杯子工程](~/Documents/ZaojingReview/CinePhysics-1213/core/project/review09/1-avoid.directorpack)，追加的 [罗盘轨道](~/Documents/ZaojingReview/CinePhysics-1213/core/project/gripcheck/tracks-d1C8wU/0.sdk.json) 与 [杯子轨道](~/Documents/ZaojingReview/CinePhysics-1213/core/project/gripcheck/tracks-d1C8wU/1.sdk.json) 单独存放。**正式 Player 尚未接入这条通道，单独重开原件仍会播放原动作。**

## 复核结论

两件作品在 F35 持有、F36 松手、F48 出现落地速度突变。原动作 F35→36 的递出腕位移只有 0.95 毫米，世界腕转 0.31°，相对前臂转角 0.22°。原有姿势键只缓出上臂、前臂与腕部。交接控制一解除，指骨在一帧内回到原动作，指面顶点最大位移达 **77.08 毫米**。

保留最后持有帧实际求解出的 15 根指骨相对原动作的局部转角，随后用四分之一秒让各关节回到当帧原动作。SDK 实测 F36 指面最大位移降至 **5.88 毫米**，F36–41 的峰值为 **17.28 毫米**，出现在 F38。两包全部整帧和 51 个线性扫掠区间均无相交或未决。指骨以外的手臂读数、掌垫、另三只手和道具逐帧不变。

| 递出手实测 | 罗盘 | 杯子 |
|---|---:|---:|
| 持有期整手最大间隙 | F11，4.08 mm | F12，4.67 mm |
| F35 掌垫到指定握点 | 10.44 mm | 10.44 mm |
| F35 掌垫到道具最近面 | 1.93 mm | 7.46 mm |
| F35 手套到道具最近面 | 0.41 mm | 0.65 mm |
| F35 拇指、食指到道具 | 4.50、37.58 mm | 7.11、24.48 mm |
| F36 整手间隙 | 5.82 mm | 5.51 mm |
| F37 整手间隙 | 17.28 mm | 16.06 mm |
| F47→48 道具速度 | 4.61→1.48 m/s | 4.60→1.81 m/s |
| F48 道具最低点相对 Y=0 | +27.44 mm | +13.80 mm |

F35 有真实近接触，但位置在手套，食指未形成稳定夹持。指定握点距离不能直接说明道具悬空。F48 是离手后速度矢量变化最大的一帧，无法由整帧最低点证明撞击发生在该帧的哪个时刻。F24 递出腕弯峰值仍有 111.15°、90.28°，需要另外审查。指骨缓出保持这些动作原值。

## 接入

只需 [release.mjs](./release.mjs)。无第三方依赖，支持浏览器或 Node。不依赖 Unity 坐标轴、骨骼名称、道具或帧号。按每条手臂、每次释放单独建轨。

```js
import {captureRelease,sampleRelease} from './release.mjs'

// 最后持有帧。raw 取握持约束前，rotation 取指骨接触停止后的最终值。
const plan = captureRelease({fps, lastHeld, joints, seconds: 0.25})
// 每个作品帧。current 每项只需 id、raw。
const pose = sampleRelease(plan, tick, current, {occupied: handHasNewOwner})
if (pose.active) {
  for (const {id, rotation} of pose.joints) setLocalRotation(id, rotation)
}
```

每项 `{id,raw,rotation}` 的两个旋转都是同一指骨、同一父骨基底下的单位四元数，字段是 `{x,y,z,w}`，Hamilton 乘法，实部为 w。以稳定的指骨 id 对齐。不同宿主需先统一局部空间与四元数乘法约定。每次求值先恢复当前动作原始姿态，应用本通道后再做蒙皮。传入上一帧输出会重复积累。新握持、换绑或新的优先动作出现时停止旧通道，改动释放时机、绑定或姿态后重新采样。禁用或撤销时直接跳过通道，输入文档和姿态都未被改写。

轨道保存 `inverse(raw) × rotation`，根据经过的作品帧用平滑三次曲线衰减，按最短路径做单位化线性插值，再右乘到当帧原始局部旋转。24 fps 下 F35 仍由握持控制，F36–40 有额外偏移，F41 起无写入。独立调用任意作品帧即可回放。无效绑定和非有限四元数会被拒绝。此处实测的手指角度下，单位化线性插值比恒角速度插值更接近私有 Player 的读数。不能假定所有引擎或更大角度都具有这种误差。

## 可核对数据

- [原版罗盘](~/Documents/ZaojingReview/CinePhysics-1213/core/project/gripcheck/report-03fedd65/0.source.json) · [SDK 罗盘](~/Documents/ZaojingReview/CinePhysics-1213/core/project/gripcheck/report-03fedd65/0.sdk.json) · [原版杯子](~/Documents/ZaojingReview/CinePhysics-1213/core/project/gripcheck/report-03fedd65/1.source.json) · [SDK 杯子](~/Documents/ZaojingReview/CinePhysics-1213/core/project/gripcheck/report-03fedd65/1.sdk.json)
- 每份报告中 `copy` 是原包 SHA-256，`order` 给出四手顺序，`rows[tick].hands[i]` 包含掌垫、最近面、各指面距离、腕弯、世界与相对腕转、位置与速度变化。距离为毫米，角度为度，速度为米每秒，速度变化是相邻帧速度矢量差的长度。编号 1–5 为拇指至小指，0 表示其他手部。按三角面三个顶点对同一手指子树的平均权重过半分类，包含覆盖手指的手套。未测力、摩擦稳定性或衣袖。帧间结果基于 [直线顶点扫掠](../sweep/README.md)，未实采小数帧。
- `read-rn4f0hnv` 包含私有 C# 参考和约束前后原始指骨。JS 导出到 `tracks-d1C8wU`，与私有参考最大局部角差 0.0000043°。随后将 JS 轨道真正喂回独立 Player，`read-0ky2ty6_` 记录其手指及全手网格。相对参考，罗盘最大顶点差 0.000409 毫米、杯子 0.000576 毫米。其余三手和道具差为零。倒序验证逐帧核对手臂、掌垫、指骨、持有和道具读数，网格按正序导出。

## 另两项独立试验

**收臂突变**出现在 F47→48。上半身动作开始退出时，递出掌心单帧移动 111.57 毫米，腕转达 13.83°，相对前臂只有 1.10°。先试提前退场重配动作权重，虽然单帧峰值降至 70.51 毫米，却让 F47 掌位提前了 253 毫米，已排除。另用本机动作退出前后的实际关节差，追加单个可删的原生缓动键。独立的 [罗盘副本](~/Documents/ZaojingReview/CinePhysics-1213/core/project/gripcheck/transition-_baqtbf8/0.directorpack) 和 [杯子副本](~/Documents/ZaojingReview/CinePhysics-1213/core/project/gripcheck/transition-_baqtbf8/1.directorpack) 只改变 F46–48 递出臂。F48 掌心位移降至 88.98 毫米，世界腕转降至 10.98°，速度突变量从 2.68 降至 1.62 米每秒。F47 姿态偏离原版最多 30.59 毫米。此选项保留 F49 之后动作，仍有较快的收臂。未与 SDK 通道混合验收。

**握力试验**使用 0.65、0.85、1 三档。0.65 在杯子 F8→9 增加了 12 对相交风险。0.85 时持有期罗盘和杯子最大间隙分别降至 1.09、0.43 毫米，杯子食指 F35 间隙约 2 毫米，但前段腕位最大偏移约 24 毫米，原生松指单帧位移反增至约 127、121 毫米。私有 C# 缓出可把这两项峰值降至 34.77、32.35 毫米。保留为试验，不建议直接替换原件。本轮 JS 快照验证针对两份原握力作品。

## 复现

从仓库根目录运行。依赖与 [私有 Player](../player/README.md) 和 [扫掠](../sweep/README.md) 相同，附加 NumPy、Pillow、FFmpeg。只在新的 C 盘目录产生数据。每个示例目录标记实测轮次，重跑时替换为上一步打印的新名称。第二次运行 `sdk_player.py` 的参数用第一次命令打印的引擎名。原正式工程和播放器都只读。

```powershell
$p = 'MapStudio/physics/core/project/gripcheck'
$env:TEMP = $env:TMP = $env:MAP_DIST = "$HOME/Documents/ZaojingReview/CinePhysics-1213/core/project/gripcheck"
python -B -X utf8 "$p/sample.py"
python -B -X utf8 "$p/dist.py" read-24sxu7cz
python -B -X utf8 "$p/tail.py"
python -B -X utf8 "$p/sdk_player.py"
node --single-threaded "$p/sdk_tracks.mjs" read-rn4f0hnv
python -B -X utf8 "$p/sdk_player.py" engine-k7wp7wih tracks-d1C8wU
python -B -X utf8 "$p/metrics.py" surface-qwmolubf surface-2mqrsriz read-rn4f0hnv surface-060bcsa5
python -B -X utf8 "$p/render.py" report-03fedd65
python -B -X utf8 "$p/movie.py" views-3zxu75yd
node --single-threaded --test --test-isolation=none "$p/release.test.mjs"
```

新报告可用 `GRIP_REPORT` 指定。八项测试均已通过。独立握力和较长缓出试验可另运行下列命令。

```powershell
python -B -X utf8 "$p/trials.py" engine-40c83451 ease
python -B -X utf8 "$p/trials.py" engine-40c83451 fingers 0.65 0.85 1
python -B -X utf8 "$p/open_hand.py" plans-12cdqqem
```
