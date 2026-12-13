# 用实采鞋服推动道具

试拍工作台第 6、7 个镜头可以选“按鞋服碰撞”。保留原来的“摆放”供同机位对照。先看第 25 帧附近，再设 Z 为 85 厘米看演员从箱边经过。确认后只在副本中增加道具和运动键，保留演员动作。撤销也先预览，再确认。工作台画的是骨架和碰撞盒，精确表面来自隔离播放器重新打开副本后采集的最终蒙皮。

## 数据和接入

- 运行时接受 `cine/parts@1`。位置、尺寸和半径使用米，右手坐标系，Y 向上，四元数 XYZW。各分片的 `position` 和 `rotation` 按作品帧保存世界变换，`sites` 是分片局部坐标。宿主提供帧率、演员编号、关节名、实测关节轨迹 `anchor` 及分片。关节轨迹不同会要求重采。
- 本次采集适配器按左右脚和小腿分组。每组依初始顶点分布切成最多 20 片。逐片对齐各帧同一批顶点，用[刚体最小二乘旋转](https://www.nist.gov/publications/purely-algebraic-justification-kabsch-umeyama-algorithm)求朝向，中心由各帧局部边界确定。对局部平均点用最远点取样，目标间隔 9 毫米，每片上限 80 点。拟合过程不读箱子的位置、冲量或接触帧。
- 每片使用一个跟随原动作的运动学刚体，附加多颗半径 4 毫米的球。道具是可受力的盒子。原关节球只在被覆盖部位移除。参考 [Rapier 碰撞体](https://rapier.rs/docs/user_guides/javascript/colliders/)和[刚体类型](https://rapier.rs/docs/user_guides/javascript/rigid_body_type/)。表演带动道具，未把反冲施加回演员。撞上重物也不会让演员自动踉跄。
- 下面的 `source` 由[推箱接口](../contact/README.md)构建。宿主应给第二种试拍结果分配唯一道具编号。另一种引擎只需提供采样和运动轨读写。播放器、Python 和测量工具不参与浏览器内的求解。

```js
import {createTake,createSession} from '../../../index.mjs'
import {choices,choose} from '../model.mjs'
import {bake} from '../../studio/bake.mjs'
import {savePackage} from '../browser.mjs'
import {inspectSkin} from './inspect.mjs'

const take=structuredClone(source)
take.native.fitted={parts,margin:.004,hz:240,outputId,source:take.native.signature}
const session=createSession(take)
const control=choices(take).find(c=>c.fitted)
const preview=session.propose(choose(take,{...control,value:[0,0,0]}))
const cache=bake(createTake(preview.project),undefined,preview.project)
await inspectSkin(preview.project,cache)
// 展示预览。只有确认时才调用以下两行。
const approved=session.approve(preview.id)
const copy=await savePackage(approved,cache)
```

`bindParts` 也可直接作用于带有刚体配置的镜头。带 `sites` 的分片用球，`margin` 是球半径。无采样点的分片采用有向盒，`margin` 是每侧外扩量。工作台按 SHA-256 匹配播放器实测包。只有匹配的版本显示实际相交帧和最近间隙。改变位置或改动求解结果会提示“当前摆放尚未实测蒙皮”。运动学采样点产生正冲量时记录“碰物”。旧关节球重叠和最终蒙皮相交分别标明。

## 结果与局限

24 fps，每段 72 帧。两份原作都从第 25 帧起走入原箱位。旧关节球版最早到第 26 帧才报碰物。下表比较两种另存方式，演员和地面逐帧一致。

| 演员 | 旧版相交帧 / 累计面配对 | 新版相交帧 | 首次正冲量 | 新版整帧最小间隙 | 新版道具首尾位移 |
| --- | ---: | ---: | --- | ---: | ---: |
| Einar | 18 / 5962 | 0 | 第 25 帧第 7 步 | 3.060 毫米 | 1.207 米 |
| Sintel | 11 / 1531 | 0 | 第 25 帧第 5 步 | 3.202 毫米 | 1.654 米 |

另两份 Z 加 85 厘米的对照均无演员冲量，最近相距 430.37、477.59 毫米。四份副本均在播放器正序、倒序重开，演员骨架和地面逐项一致，道具轨迹与工作台最大位置差小于 0.000061 毫米。

每个作品帧有 10 个物理子步。两段原箱位共 1440 个步末，脚和小腿与箱子均未测到相交。最小间隙 0.431、3.153 毫米。首次正冲量的步末仍相距 5.718、4.840 毫米。有正冲量的子步最大间隙 11.786、9.928 毫米，近景仍有提前响应风险。子步使用实际箱子轨迹，演员取前后整帧顶点的线性插值。不能据此断定步内没有穿插或求出接触瞬间的间隙。

使用有向盒的两次试验出现约两厘米的提前响应。改用表面点后，2 和 3 毫米半径在第一位演员上仍测到帧间相交。两人共同采用 4 毫米是这次比较的结果。球数分别为 2276 和 2403。个别片达到数量上限后，局部覆盖距离可达 18.82 和 12.92 毫米，最大形变残差达 23.21 和 11.06 毫米。对新衣物、快速踢动、细道具和其他机位必须重新核对，不能把整体性能推给任意角色。

本机 Ryzen 9 8945HX，Chrome 159 关闭 GPU。一次完整试拍从点击到可看分别 8.38、9.83 秒。缓存后实播 23.88、23.86 fps，倒拖 P50 / P95 为 3.4 / 4.9 和 3.9 / 7.4 毫秒。后台并行测量会影响时间。当前适合剧情编辑预计算。

## 复现与证据

在 `MapStudio/physics` 运行。依赖与初次取样见[整帧测量](../skinwalk/README.md)，同一批实测还做了[子步复核](../skinwalk/sub/README.md)。以下是本次输出目录名，重新运行后替换为新目录，证据都在本机。

```powershell
$p = Join-Path $HOME 'Documents/ZaojingReview/CinePhysics-1213/core/project'
$m = "$p/motionfit"
$s = "$p/skinwalk"
$src = "$p/contact/replay-Xq62VW"
python -B core/project/motionfit/fit.py "$s/sample-zx334j1m" "$m" walk-0 walk-1 --parts 20 --spacing-mm 9
node core/project/motionfit/trial.mjs "$src" "$m/bind-ttlzzpgk" "2,240" "3,240" "4,240" "5,240"
node core/project/motionfit/prepare.mjs "$src" "$m/bind-ttlzzpgk" "$m/test-tU3YVm" 4 240
$lib = "$m/library-nf9cYO"
python -B core/project/skinwalk/measure.py "$lib/0-on.directorpack" "$lib/1-on.directorpack" "$lib/0-off.directorpack" "$lib/1-off.directorpack"
python -B core/project/contact/sample.py "$lib/0-on.directorpack" "$lib/0-off.directorpack" "$lib/1-on.directorpack" "$lib/1-off.directorpack"
node core/project/contact/verify.mjs "$p/contact/sample-wjp0s1x0" "$lib" "$p/contact/sample-5q_q7ua5"
node core/project/motionfit/evidence.mjs "$lib" "$s/checked-z_8u7tsc" "$s/checked-uqtam1g8" "$p/contact/sample-5q_q7ua5"
node --test core/project/contact/contact.test.mjs
python -B core/project/motionfit/test_fit.py
```

用 `motionfit/review-QkodDX` 中两份 `*.original.take.json` 替换[工作台上版](../INTERVALS.md)最后两个镜头。运行 `node core/studio/check-ensemble.mjs 页面.html 新镜头目录 新证据目录 --contact --video`。接着运行 `node core/project/desk/play.mjs 新证据目录 新回放目录` 和 `node core/project/timing.mjs 页面.html 新计时目录 1 5 6`。

- `skinwalk/sample-mwdhd3gz`、`skinwalk/audit-y52xxbrr` 和 `skinwalk/checked-uqtam1g8` 为最终播放器顶点、面配对和独立重算结果。子步表为 `skinwalk/sub/table-52z2bwxs/steps.csv`。
- `../studio/director10.html` 是七镜头工作台，`contact/review10` 为实际导出的可编辑工程、原速片段和撤销对照。六段共 432 帧，浏览器播放见 `contact/play10/report.json`。选项计时见 `timing10fit/report.json`。
