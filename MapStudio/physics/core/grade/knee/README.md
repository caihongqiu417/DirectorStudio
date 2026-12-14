# 在工作台试调膝盖

打开本机 `~/Documents/ZaojingReview/CinePhysics-1213/core/project/kit-teLoNH/review/index.html`，先看第 05、06 组。页尾“小腿调整后”有三份走位记录，“调整膝盖后”有两份新作品。要改走位请用同一审片包的工作台，旧版本没有这项控制。

1. 打开“小腿调整后”的第一份或第二份记录。也可在工作台第 4 镜头先选“贴坡 · 用脚掌推物”，走位 X、Z 分别填 8、69 或 0、75 厘米。确认后再选“贴坡 · 减少小腿穿插”并确认。
2. 选择“贴坡 · 调整膝盖避开…”并计算。两侧均使用当前确认的走位，左侧保持调整前的膝盖，右侧播放新动作和重新求解的场景。图形为骨架示意。小腿与脚掌按骨点、碰撞半径和箱面估算，无法据此判断成片鞋服蒙皮有无相交。
3. 先原速看完整段，再点“小腿近景”。左右共用调整前的同一固定机位，自动停在新版本穿入最深的帧。可切到反面和侧面，按方向键逐帧查前后动作。再次点“小腿近景”恢复全景。确认后另存。撤销和重做也会先给预览。换走位从原步态重算，避免把上一条路线的避让带到别处。

## 接入

```js
import {createSession,createTake} from '../../../index.mjs'
import {optionsFor,tryKnee} from './index.mjs'

const session=createSession(take)
const option=optionsFor(take).find(c=>c.id===actorId&&c.boxId===bodyId)
if (option) {
  const result=tryKnee(take,option,createTake)
  if (result.project) {
    const preview=session.propose(result.project)
    if (await confirmPreview(preview.project)) {
      const updated=session.approve(preview.id)
      await saveNewTake(updated)
    } else session.discard(preview.id)
  }
}
```

宿主提供确认和另存操作。无交叉或两种调整都没有通过时，返回说明，保持当前记录不变。入口按演员、刚体和碰撞形状辨认对应物件。适用场景是已有贴坡步态、成对的小腿与脚掌驱动体、两根腿骨和单个可选的独立动态盒体。关节连接物件和复合形状不列在候选里。每次只针对所选的一个物件。

[膝盖路径算法](../placement/README.md)以米和秒为单位。本轮试算原走位、完整调整、一半调整，每次都求解完整镜头。筛选标准是小腿峰值需下降，脚掌进入量增幅不超过 3 毫米，承重时脚跟横向漂移增幅不超过 1 毫米，箱体相同帧的位置偏差不超过 100 毫米。额外检查有无推箱、关节值、布料顶点和演员逐帧涉水状态。物件触水和波峰可以变化。这些是当前试拍的取舍，不能作为所有题材的验收门槛。仅用于画面修正的膝盖叠加未启用。

## 124 帧实测

| 走位 | 采用 | 小腿最大穿入 | 脚掌最大穿入 | 支撑脚跟漂移 | 箱体同帧最大偏移 |
| --- | ---: | ---: | ---: | ---: | ---: |
| X +8、Z +69 厘米 | 100% | 23.63 → 4.47 | 0.36 → 2.74 | 0.83 → 1.02 | 62.44 |
| Z +75 厘米 | 50% | 23.30 → 16.05 | 11.01 → 11.01 | 0.46 → 0.46 | 30.07 |
| 原路线推门穿布 | 保持 | 0 | 0 | 0.34 | 0 |

表中长度单位为毫米。第二条路线用完整调整会加重至 38.92 毫米，因此被排除。箱子触水由 109 变为 111 帧。第三条路线碰布 21 帧，演员连续涉水 124 帧。三条路线的试拍均保留场景内原有的一处无可画碰撞形状提示。

`grade/placement/check-18/result.json` 记录实际界面的三条路线。包含中途放弃、确认前禁止导出、重开、反向定位、撤销、重做和换位。两件新作品的动作与独立求解一致，刚体配置与各自原版一致。`play-18/report.json` 记录四段正反面原速片。一次单独播放第二条路线的反面时掉了 1 帧。前次 `play-17` 的四段均完整。实测生成 124 帧的工作线程用时约 6.36 和 6.50 秒，直接缓存候选的演算画面。机器负载会影响耗时。

在 `MapStudio/physics` 使用已实测的本地文件复核，独立输出目录需为新目录。切换工程要重新计算。以下过程不会改动输入。

```powershell
$root=Join-Path $HOME 'Documents/ZaojingReview/CinePhysics-1213/core'
$env:TEMP=$env:TMP="$root/tmp"
$env:MAP_DIST="$root/dist"
node --test core/grade/knee/knee.test.mjs core/grade/placement/placement.test.mjs
$out="$root/grade/placement/review-"+[guid]::NewGuid().ToString('N')
node core/studio/check-ensemble.mjs "$root/studio/director18.html" "$root/grade/placement/run-wIElR8" $out --knee "--from=$root/grade/feedback/check-12" --video
node core/project/desk/play.mjs $out "$out-play"
$kit=node core/project/kit/build.mjs $root --knees
node core/project/kit/check.mjs $kit[0]
```
