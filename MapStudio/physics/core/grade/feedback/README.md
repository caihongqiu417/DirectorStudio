# 同腿驱动力矩分配试验

这是上一轮 192 Hz 复合脚掌与小腿驱动的可选提案。只改变每条小腿与脚掌的力矩上限和小腿跟随恢复率。保留输入动作、支撑、场景、碰撞形状、刚体步长和每体质量、最大推力。没有用视觉贴图层校正。已通过工程序列化、重新打开、回拖、撤销后重算和重做预案校验。

## 接入

```js
import {drivePreview} from '../drive/index.mjs'
import {feedbackPreview} from './index.mjs'
import {createSession, createTake} from '../../../index.mjs'

const {id} = source.metadata.grade
const previous = drivePreview(source, {id, hz:192}).project
const session = createSession(previous)
const {project, diagnostics} = feedbackPreview(previous, {id})
const offer = session.propose(project)
const timeline = createTake(offer.project)
try {
  draw(timeline.at(tick))
} finally {
  timeline.dispose()
}
// 仅由确认操作触发 session.approve(offer.id)
// 撤销同样先展示 session.undo() 的预案
```

若输入已经是上一轮的 `*-finer.take.json`，直接作为 `previous`。保持原路径，避免重复拟合球列。输出仍由标准 SDK 接受。颜色、演员造型和鞋服不在本模块调整。

`shinShare` 是原单腿小腿加脚掌力矩预算中分给小腿的比例。默认 0.70，实测将 20 + 20 牛顿米改为 28 + 12 牛顿米。`shinRate` 是小腿恢复率，实测从每秒 90 提到每秒 300。脚掌仍为每秒 90。总力矩上限相同，两只刚体仍各自限力。此项不是真正的关节连接。通过调整跟随驱动和可用转矩改变箱体反应，无法保证每个镜头都更好。

## 复现

在 `MapStudio/physics` 中执行。输入目录是上一轮 `drive/run.mjs` 全部通过的目录。可以在命令末尾额外指定输入路线序号。三条路线按 X +8、Z +69 厘米，Z +75 厘米，原始推门穿布的顺序输入。

```powershell
$env:TEMP = $env:TMP = $env:WALK_OUTPUT
node --test --test-concurrency=1 core/grade/feedback/feedback.test.mjs
node core/grade/feedback/run.mjs "$env:WALK_OUTPUT" "$env:WALK_DRIVE"
node core/grade/feedback/contrast.mjs "$env:WALK_OUTPUT" "$env:WALK_DRIVE/1-finer.take.json"
```

输出 `run-*/report.json` 中的 `original` 为单球脚跟原作，`before` 为上一轮 192 Hz 版，`after` 为本次提案。`reference` 与 `candidate` 在相同作品帧记录膝、踝、两代理分离、施加冲量和箱体间隙。膝端与踝端取刚体中点向两端各延伸半原骨长，沿该帧刚体实际旋转计算，未把缩短 4 毫米的胶囊末端误当作骨端。`*-feedback.take.json` 是可编辑工程，`*.trace.json` 逐帧记录了动画几何和刚体几何。位置向量用米，误差、间隙和位移用毫米，冲量用牛顿秒。

## 124 帧实测

| 走位 | 动画小腿最大入箱 | 刚体膝端最大误差 | 刚体踝端最大误差 | 支撑脚跟最大漂移 | 箱子水平净位移 |
| --- | ---: | ---: | ---: | ---: | ---: |
| X +8、Z +69 | 23.83 → 23.63 | 29.41 → 25.58 | 23.71 → 23.90 | 0.83 → 0.83 | 140.59 → 187.91 |
| Z +75 | 51.52 → 23.30 | 51.66 → 25.70 | 58.44 → 20.48 | 0.46 → 0.46 | 663.47 → 697.84 |
| 推门穿布 | 无 | 5.33 → 1.72 | 5.61 → 1.73 | 0.34 → 0.34 | 67.08 → 67.08 |

第二条路线第 37 帧右小腿受到箱体冲量时，上一轮右脚跟距目标仅 0.031 毫米。膝端和踝端却偏出 51.66 和 42.02 毫米。实际胶囊与箱子仅相交 0.024 毫米，按动画目标绘制的小腿进入 51.52 毫米。调整后该帧膝端和踝端误差分别降为 10.15 和 4.68 毫米，动画小腿仍进入 8.97 毫米。全段最大值转到第 36 帧。第 40 帧独立脚掌与小腿踝端分离由 58.44 降至 0.017 毫米。

**保留为预览。** 第一条路线第 7 帧的主要问题仍在，实际小腿胶囊最大穿入从 0.022 增到 0.658 毫米。第二条路线脚掌最大入箱仍是 11.01 毫米，推箱从 26 帧变为 23 帧，箱子触水从 108 帧变为 109 帧。所有路线演员涉水 124 帧。布料顶点、挡板角度与上一轮的完整轨迹摘要一致。小腿恢复率对接触时机敏感，只在上述样本中验证过，无法用单一配置消除穿插。

## 拆开两个参数

`contrast.mjs` 独立跑完第二条路线的全部 124 帧。下表记录小腿进入和支撑时刚体脚尖漂移，单位毫米。只加快恢复会让峰值增大。仅调力矩份额虽能减轻小腿穿插，却增加落脚后滑动。

| 小腿力矩份额 | 恢复率（每秒） | 小腿最大入箱 | 支撑脚尖漂移 |
| --- | ---: | ---: | ---: |
| 50% | 90 | 51.52 | 0.73 |
| 70% | 90 | 28.69 | 4.31 |
| 50% | 300 | 55.04 | 2.20 |
| 70% | 300 | 23.30 | 0.72 |
| 70% | 270 | 38.99 | 1.91 |
| 70% | 330 | 23.60 | 0.73 |
