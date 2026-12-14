# 按新箱面复算下一只摆动脚

这一项试拍同时看脚掌穿入峰值和超过 1 毫米的作品帧数。两项都要比当前镜头小才提供预览。脚掌外形按骨点和半径估算，实际刚体另行检查。两脚同时穿入时按较深的一侧计一次。小于等于 1 毫米的轻擦也留在报告里。

## 与另一项脚步试拍的取舍

两项都从已贴坡并完成脚掌、小腿驱动的同一份工程起算，复核样例还确认过膝盖调整。每段 124 帧，24 帧每秒，刚体求解 192 Hz。表中距离为毫米。

| 走位 | 版本 | 脚掌最大穿入 | 超过 1 毫米的帧数 | 大于零且不超过 1 毫米的帧数 | 小腿最大穿入 | 箱心同帧最大偏移 |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| X +8、Z +69 厘米 | 原步态 | 2.74 | 2 | 0 | 4.47 | 0 |
| 同上 | 调整脚步 | 2.11 | 2 | 0 | 4.32 | 22.40 |
| 同上 | 缩短脚掌擦碰 | 2.50 | 1 | 1 | 4.39 | 4.38 |
| Z +75 厘米 | 原步态 | 11.01 | 4 | 0 | 16.05 | 0 |
| 同上 | 调整脚步 | 6.19 | 7 | 1 | 14.44 | 46.56 |
| 同上 | 缩短脚掌擦碰 | 8.41 | 3 | 2 | 15.64 | 18.98 |
| 原位穿过门帘 | 三版相同 | 0 | 0 | 0 | 0 | 0 |

第二路的新结果要看第 8、9、10、25、26 帧。右脚第 8 帧从 11.01 降到 8.13，第 9 帧从 8.16 降到 7.26，第 10 帧出现 0.94 的轻擦。左脚第 25 帧从 6.10 降到 0.75，**第 26 帧从 6.09 增至 8.41**。虽然超过 1 毫米的作品帧数从 4 降到 3，所有大于零的帧数从 4 增到 5。另一项“调整脚步”仍有较低的全段峰值。近景应按演员实际朝向和遮挡选择。

第一路只改右脚第 7 至 10 帧，第 7 帧仍有 0.90 的轻擦。第二路改右脚第 8 至 11 帧及左脚第 24 至 27 帧。两路脚跟最大改动分别为 0.89 和 8.91 毫米，踝部相对角最多改变 0.07 和 0.94 度。两个工程都保留骨盆、承重期腿脚世界坐标和旋转，支撑骨点到原地形的高差与水平漂移保持不变。

## 接入

```js
import {createTake, createSession} from '../../../index.mjs'
import {optionsFor, tryStepFit} from './index.mjs'

const session = createSession(source)
const option = optionsFor(source).find(v => v.id === actorId && v.boxId === boxId)
if (option) {
  const result = tryStepFit(source, option, createTake)
  showNote(result.note)
  if (result.project) {
    const offer = session.propose(result.project)
    if (await confirmPlayback(source, offer.project)) {
      session.approve(offer.id)
      await saveCopy(session.project)
    } else session.discard(offer.id)
  }
}
```

提示、审片和另存操作由宿主提供。撤销先展示 `session.undo()` 的预案。可传第四、五参数 `report(pass,tick)`、`observe(project,frame)` 供工作台缓存。原版和候选最多合计五轮，实际两个推箱镜头各算三轮，单进程试验约 5.9 和 6.1 秒。观察回调可能收到最终被拒的预案，应以返回的 `project` 判断可否展示。

操作编号是 `stepfit`，与 `step` 二选一。确认后保存 `metadata.stepAdjustment`，其中 `strategy` 为 `stepfit`。走位改变时从 `levelWalk` 重建并清除之前的膝盖和脚步统计，改箱时也要让旧统计失效。沿用工作台已有的独立单盒、复合脚掌和小腿胶囊绑定。要求有明确支撑时段、原地形采样、完整腿脚世界骨点与四元数。位置单位为米，时间单位为秒，四元数顺序 xyzw。

## 算法和限制

1. 从真实求解的逐帧箱心、旋转与全尺寸求脚掌的连续变半径线段到盒面的间隙。仅处理未承重的脚。按实际相交深度选最深的一段连续擦碰。
2. 用水平间隙梯度估计避让方向，把第一段校正的中心向后移约 1/24 秒。先试估计位移的 65%，必要时改用 30%，影响半宽 1/12 秒。校正不跨支撑边界。复用 [摆动脚的双骨和地形约束](../step/README.md)，每次都完整重算场景。
3. 如果第一步降低了峰值但未通过全部检查，就用新求得的箱面筛查后续另一只脚。第二段按更新后的间隙和方向试算一次 125% 校正，重算后与最初工程比较。上述参数来自有限走位试验，未验证任意步速、箱形和地形。
4. 保留 [上一轮](../step/README.md) 对腿长、地形、跟随、关节、布和演员触水的检查。还要求支撑脚尖漂移与实际小腿胶囊最大穿入增量各不超过 0.1 毫米，箱心同帧偏差不超过 50 毫米，逐帧波峰差不超过 3 毫米，箱子触水总帧数相同。按最先通过全部条件的方案给预览。没有移动初始箱子、缩小几何或更改质量与力矩。

两条推箱路线支撑脚跟漂移分别为 1.02 → 1.02、0.46 → 0.45 毫米。脚尖漂移分别约 1.30、0.72 毫米。脚掌刚体离地最低约 −0.069、−0.665 毫米。实际小腿胶囊最大穿入从约 0.002 增至 0.004、0.069 毫米。箱子水平净位移 127.23 → 122.95、678.51 → 680.93 毫米。脚与小腿对箱施力的帧数从 11 → 15、22 → 23。逐帧波峰最大差约 0.118、0.511 毫米。箱子触水仍为 117 和 111 帧，演员三路均涉水 124 帧。门角和布顶点摘要一致，原位对照仍有 3 帧碰门和 21 帧碰布。

采用作品帧离散采样，不能推断帧间扫过的最长持续时间。这里没有测量鞋服蒙皮，也未验证多箱同时挤压。支撑期间发生的穿入会保留。若最深时段无法调整或没有通过条件的方案，返回说明并保持当前镜头。

## 复现与证据

在 `MapStudio/physics` 执行。输入目录包含 `knee-0.take.json`、`knee-1.take.json` 和 `unchanged-2.take.json`。第三个参数可指向上一轮 `step/run.mjs` 的结果，便于比较不同阈值的擦碰帧数。输出位置选已有的独立目录。用各脚本打印的新目录设置 `$run`、`$movie`。

```powershell
$env:TEMP = $env:TMP = $env:WALK_OUTPUT
node --test --test-concurrency=1 core/grade/stepfit/stepfit.test.mjs
node core/grade/stepfit/run.mjs "$env:WALK_OUTPUT" "$env:WALK_INPUT" "$env:WALK_STEP"
node core/grade/step/movie.mjs "$env:WALK_INPUT" "$run"
./core/grade/step/play.ps1 "$movie"
```

`run-*/report.json` 记录每路原作、候选、支撑、状态摘要、脚掌穿入量与不同阈值的帧号。重算后重新打开，再回拖并对照整段轨迹，检查确认、撤销及重做预案。可编辑文件为 `*-step.take.json`，未触发时保留原样副本。`*.trace.json` 为逐帧记录。两份录片脚本只读复用上一轮工具，输出留在本次独立目录。原速 24 帧每秒，372 帧，15.5 秒，解码无重复或掉帧。

浏览器验收入口 `check.mjs` 导出 `verifyStepFit`，参数与 `stepui/check.mjs` 相同。`fixtures` 指向本轮 `run-*`，`prior` 指向上述工作台输入目录，还需同目录原有的 `moved-0.take.json` 和 `moved-1.take.json`。覆盖计算取消、放弃、确认、另存、撤重、重开、换位清除及无触发原样保存。结果中的 `contact.before` 和 `contact.after` 列出 `overAny`、`overHalf`、`over1`、`over5`、`lightCount`、`lightTicks` 和 `over1Ticks`。其中轻擦指大于零且不超过 1 毫米的帧。浏览器实际结果以接入方运行的报告为准。

接入工作台后可按以下方式复验。`WALK_PAGE` 是已包含两种脚步操作的离线工作台页面，`WALK_CHECK` 指向新的浏览器验收输出目录。

```powershell
node core/studio/check-ensemble.mjs "$env:WALK_PAGE" "$run" "$env:WALK_CHECK" --stepfit "--from=$env:WALK_INPUT" --video
```

本轮工作台的 `check-24/result.json` 中，两条碰箱路线均通过撤销、重做、重开和换位检查，第三条原样保留。轻擦分别为 1、2、0 帧，浏览器错误列表为空。
