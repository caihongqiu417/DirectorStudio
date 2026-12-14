# 避让间隙复查

从已保存的强推原稿沿世界 X 轴移动演员，生成仅供检查的 `cine/take@1`。每份都从原稿独立重算。保留地形、物件、质量、驱动配置和手排事件。默认移动量为 90 和 100 毫米。自动避让的质量判定单独记录，默认两版均未通过，不能按已确认方案使用。

## 最小调用

从 `MapStudio/physics` 调用。直接复用 `portguard` 使用的 `adjustWalk`，从未贴坡的动作重建支撑和腿脚，再按原三角面拟合。以下代码只返回预览。

```js
import {previewSidestep,signature} from './core/grade/sidestep/index.mjs'

const input = {id:source.metadata.grade.id, signature:await signature(source)}
const preview = await previewSidestep(source, {...input, offset:[.09,0,0]})
const take = preview.project
```

`offset` 采用世界米和 X、Y、Z 顺序。高度由地面决定。返回原作签名 `signature`、候选签名 `candidate`、各部位最大水平误差与垂直变化量 `errors`。输出保留源标题，使用 `metadata.sidestep.status` 识别预览。源作改变、重复套用或超出地形范围会抛出异常。

## 复测

将 `PUSH_CAPTURE_HOME` 设为含 [已核验强推原稿](../pushcapture/README.md) 的审片资料 `core` 目录，`SIDESTEP_OUTPUT` 指向独立输出目录。

```powershell
node --test --test-concurrency=1 core/grade/sidestep/sidestep.test.mjs
node core/grade/sidestep/prepare.mjs "$env:PUSH_CAPTURE_HOME" "$env:SIDESTEP_OUTPUT" 90 100
# 将 SIDESTEP_RUN 设为上一行打印的新 run-* 目录
node core/grade/sidestep/verify.mjs "$env:PUSH_CAPTURE_HOME" "$env:SIDESTEP_RUN"
```

末尾可传任意一组互不重复的正毫米数，支持小数。例如将 `90 100` 换成 `84.5` 仅生成这一版，换成 `80 84.5` 同时复查原对照。省略数值默认生成 90 和 100。各版文件为 `<毫米数>/preview.take.json`。

`manifest.json` 保存来源、实际位移误差和 SHA-256。每次核验写入独立 `check-*` 的 `report.json` 与逐帧 `*.trace.json`。验证脚本先核对原稿和 80 毫米工作台试拍副本，再独立读回、重新生成各份预览并比较签名。指定 80 毫米时额外校验全部输入帧和整段求解摘要与已有工作台副本一致。历史操作只在内存副本中模拟，检查丢弃、撤销、重做和再次撤销。不会保存批准记录。

## 实测

24 帧/秒，124 帧，刚体每秒 192 次求解。两版的完整物理系统与原作逐项一致。每版两次重算的全帧摘要一致，回拖至第 123、72、69、42、0 帧也相符。距离单位均为毫米。

| 指标 | X +90 | X +100 |
| --- | ---: | ---: |
| 骨盆与脚跟最大水平偏差 | 小于 0.000001 | 小于 0.000001 |
| 脚尖最大水平偏差 | 0.8113 | 0.8113 |
| 骨盆最大垂直变化 | 8.101 | 8.888 |
| 第 69 帧右小腿目标至箱面净空 | 8.692 | 18.666 |
| 同帧受力后小腿代理净空 | 8.691 | 18.665 |
| 全段脚掌目标最小净空 | 77.586 | 87.515 |
| 刚体脚掌穿地峰值 | 0.639 | 0.666 |
| 承重脚跟最大跟随偏差 | 2.081 | 2.140 |
| 支撑期脚跟、脚尖漂移 | 0.919、0.595 | 1.054、0.723 |

两版的演员均未碰箱、挡板或挂布，演员涉水 66 帧，箱子触水 123 帧。箱子水平净移 35.904 毫米，但演员对箱子没有接触冲量。两版均改变推箱接触，脚掌穿地与承重跟随偏差超出原避让预算，100 毫米版还增加了支撑滑动。

小腿数据仅覆盖骨段和碰撞代理。主线另做整面几何检查，90 与 100 毫米版净空分别为 6.254、16.156 毫米。80 毫米对照在第 69 帧仍有大腿靠近膝端穿入 2.392 毫米，单查顶点会漏掉。复核其他位移时请同时检查整面间隙和 `report.json` 各版的 `reasons`。本目录脚本不运行浏览器或 Player。
