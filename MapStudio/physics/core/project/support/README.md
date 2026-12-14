# 退手时保持另一只手或站脚

[正面原速](~/Documents/ZaojingReview/CinePhysics-1213/core/project/support/trial-Lnpzde/front.mp4) · [反面原速](~/Documents/ZaojingReview/CinePhysics-1213/core/project/support/trial-Lnpzde/back.mp4) · [罗盘逐帧](~/Documents/ZaojingReview/CinePhysics-1213/core/project/support/trial-Lnpzde/0.rows.json) · [杯子逐帧](~/Documents/ZaojingReview/CinePhysics-1213/core/project/support/trial-Lnpzde/1.rows.json)

每段先放罗盘，再放杯子，各 52 帧，24 帧每秒。上排三栏依次是普通版、换了持物角度的表演、接收者左臂追加三条退手键的表演。下排绿色分别试算右手和左脚。两项独立预览，没有把它们当成播放器重新演过的一条动作。

## 导演怎么选

| 选择 | 保留什么 | 适用情况 |
|---|---|---|
| 允许跟随 | 三键版完整表演 | 右手空着，允许肩带和重心带动右手 |
| 保持一只手 | 换角版同帧的右掌位置与手部朝向 | 想保留导演已排好的动作，允许小幅转肩 |
| 保持站脚 | 落定时恢复换角版脚踝和脚尖，摆脚时逐渐放开 | 需要稳定踩点，同时保留收步 |

这两段的右手没有扶物证据。三键版 F24–35 接收者右手蒙皮离交接物最近仍有 732.00 和 718.50 毫米。右掌沿原轨迹是导演选项。假设 F24 起扶住一个固定点到 F26，两段右掌到假设点的偏差为 11.18 和 12.67 毫米，其中原动作已有 8.53 和 8.52 毫米。短窗口可求解到该位置。若一直固定到 F35，原表演中右掌离初始位置最远为 204.70 和 209.08 毫米，求解器拒绝这种预览。没有新建虚构的桌面或扶手。

## 真正改变了多少

比较同一作品帧的三键版与换角版。普通版单独列作表演参照，不拿它替代换角后的初始位置。下面列出的预览数值来自骨架解算。

| 接收方实测与预览 | 罗盘 | 杯子 |
|---|---:|---:|
| F30 右腕每帧位移，普通 → 换角 → 三键 → 保持手，毫米 | 96.29 → 94.84 → 95.23 → 94.84 | 99.30 → 97.89 → 98.41 → 97.89 |
| F28 右腕同帧新增位移，毫米 | 10.09 | 15.00 |
| F28 右掌新增位移 → 保持手后，毫米 | 9.74 → <0.001 | 14.49 → <0.001 |
| 固定肩位时 F28 手臂伸直仍差，毫米 | 1.49 | 2.64 |
| 保持手所需最大肩带转角 | 1.32° | 1.95° |
| 保持手后右腕相对前臂每帧最大转角 | 0.77° | 1.16° |
| F26 左脚新增水平位移 → 保持站脚后，毫米 | 3.34 → <0.001 | 5.13 → <0.001 |
| F28 左脚同帧差 → 过渡后，毫米 | 8.92 → 1.18 | 13.55 → 1.79 |
| F30 左脚趾骨高于 F24，毫米 | 25.19 | 26.73 |
| F24–35 换角版左脚水平收回距离，毫米 | 141.85 | 150.53 |
| 右脚三键版与换角版同帧最大差，毫米 | 0.00031 | 0.00043 |
| 左脚新增加速度峰值 → 保持站脚后，米每平方秒 | 1.44 → 0.62 | 2.35 → 0.92 |

**代价和限制。** 右掌保持原轨时，右腕相对前臂的相邻转角从近零增加，世界转角峰值仍约 2.11°。手臂长度与肘弯保持，右腕弯折最小值从约 6.89° 降为 5.10° 和 4.28°。左脚过渡会影响摆脚轨迹。最早的四帧渐放把新增加速度提高到了 2.41 和 3.58 米每平方秒，[早期结果](~/Documents/ZaojingReview/CinePhysics-1213/core/project/support/trial-BQzoHB/)仅作反例。当前按两次落定之间的剩余自由度合成渐放，不在过渡中点切换最近端点。

新增加速度按同帧位置差做二阶差分后乘帧率平方。窗口计至 F37，覆盖收势两帧。它描述动作突变，不提供物理受力。参考版 F24–26 左脚落定，F27 开始抬脚，F34–35 再次落定。右脚在该区间持续稳定。播放器的 `StagePlayback.Contact.ApplyExchangeBody` 从肩位与目标方向计算重心，`ActorTerrainFeet.TransferSupport` 在迈步时将支撑点交给留在地面的腿。结合骨点可判断右脚在左脚抬起期间承担支撑任务。双脚落定时的受力比例、鞋底到地面的实距和摩擦力未采集，不能从骨点推出。

## 最小接入

`index.mjs` 为独立的 ES 模块。输入取两份经核实的 `*.actors.json`，右手坐标系，Y 向上，单位米，四元数为 `[x,y,z,w]`。每帧按演员 ID 选取骨架，不依赖演员数组下标。动画源需要递增且完整的作品帧，以及对应的手掌、手腕、手指、骨点和朝向。

```js
import {planSupport, confirmPreview} from './index.mjs'

const input = {reference, edited, actor, interval:[24,35], mode:'hand', side:'right'}
const plan = planSupport(input)
if (!plan.issues.length && directorConfirmed) {
  const preview = confirmPreview(input, plan, 'preview')
  drawActors(preview.frames[tick].actors)
}
// 撤销时直接重新绘制 edited.frames[tick].actors。
```

- `mode:'foot', side:'left'` 试左脚，`mode:'foot', side:'right'` 复核右脚，`mode:'follow'` 不改轨道。每项单独基于三键版求解。传入 `anchor:[x,y,z]` 才将掌心对准指定世界点。该点和持续区间需由导演明确指定。
- 区间端点都包含在内，前后过渡可超出该区间。默认手部过渡 1/6 秒，脚部 1/3 秒。可传 `fade` 指定过渡的帧数。未受影响帧不改。两件实测的 F0–24 和 F35–51 与三键版相同。
- 右臂在锁定肘弯的条件下寻找最接近原肩位的球面交点，再旋转上臂和前臂。腿部用原骨长和弯曲方向求膝点。每帧 `patch.joints` 是世界位置，`patch.rotations` 是对原世界朝向左乘的旋转增量，不能当成本地欧拉角。宿主应先缓存原世界姿态，再从父到子写入。没有轴向扭转证据时，脚尖方向用最短转动对齐。
- 落定候选要求原片脚踝和脚趾骨同时处于各自最低高度以上 1 毫米内，连续至少三帧，速度不超过 12 毫米每秒，全段相对首尾位移均不超过 1 毫米。这里只用于固定平地和当前输入的预览。坡地、移动载具、蹬地转脚和长时间腾空需额外提供真实支撑面。仅有自由脚区间时拒绝锁定。
- 单帧目标修正超过 30 毫米、肩带需要转过 6°、肢段转过 8°、长度不可达、弯曲方向退化时，整份方案不可确认。这些是当前预览的保守限制。

已保存项目建议用 `verified.mjs`。宿主须独立保存 `binding`，并从实际工程计算 `currentCopy`。原始字节按 SHA-256 核实，重新序列化的 JSON 不能替换原始采样。此处只允许确认当前预览，禁止凭这份记录写入播放器工程或声称通过新蒙皮验收。

```js
import {openSupport} from './verified.mjs'
const session = await openSupport(binding, referenceBytes, editedBytes)
const choice = {mode:'foot', side:'left'}
const plan = session.plan(choice)
if (directorConfirmed && !plan.issues.length) {
  const preview = session.confirm(choice, plan, 'preview', currentCopy)
  drawActors(preview.frames[tick].actors)
}
```

## 证据和复测

[罗盘报告](~/Documents/ZaojingReview/CinePhysics-1213/core/project/support/trial-Lnpzde/0.report.json) · [杯子报告](~/Documents/ZaojingReview/CinePhysics-1213/core/project/support/trial-Lnpzde/1.report.json) · [罗盘三键工程](~/Documents/ZaojingReview/CinePhysics-1213/core/project/retreat/world-1opy8km6/0.directorpack) · [杯子三键工程](~/Documents/ZaojingReview/CinePhysics-1213/core/project/retreat/world-1opy8km6/1.directorpack)

原生两版来自 `anglecapture/run-mocat580` 与 `retreat/world-1opy8km6`。核对 `verified.json` 中作品、骨架、整帧状态和 SDK 原始字节摘要，并将原生世界骨点逐帧转换回 SDK 核对。正倒序依据为既有播放器实采。普通版用 `combined/check-16` 的可编辑镜头和对应落地工程，接方双手与 `combined/before-t3g6pvkq` 原生掌腕坐标逐帧一致，脚部来自该镜头 SDK 骨点。原生蒙皮距离沿用 [退手审计](../retreat/README.md)。此次没有复制或运行播放器，没有改动现存工程。新增预览未经蒙皮、衣料、整身和帧间碰撞复核。

在本目录用 Node 24 复测，原速诊断片另用 Python、Pillow、微软雅黑与 FFmpeg。每次输出写到新目录。

```powershell
$env:SUPPORT_PROJECT = '~/Documents/ZaojingReview/CinePhysics-1213/core/project'
$env:TEMP = $env:TMP = $env:MAP_DIST = "$env:SUPPORT_PROJECT/support"
node --single-threaded --test --test-isolation=none support.test.mjs
$outputDir = node --single-threaded run.mjs $env:SUPPORT_PROJECT | Select-Object -Last 1
python -B -X utf8 film.py $outputDir
```

两件各两项测试通过，包括真实骨架、演员次序交换、世界换位、左右镜像、逆序时间线、骨长与旋转复核、还原三键版、错误包与改帧拒绝。镜像和逆序用已采骨架变换验证求解器，未重新拍摄不同演员。两段片各为 1440 × 816、104 帧。图像由 CPU 投影骨点绘制，仅用于检查动作和轨迹。
