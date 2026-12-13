# 两帧之间有没有擦过

[正面原速](~/Documents/ZaojingReview/CinePhysics-1213/core/project/sweep/film-727sa7rq/front.mp4) · [反面原速](~/Documents/ZaojingReview/CinePhysics-1213/core/project/sweep/film-727sa7rq/back.mp4) · [两处半速对照](~/Documents/ZaojingReview/CinePhysics-1213/core/project/sweep/film-727sa7rq/half.mp4)

左列为交付杯子，右列为追加避让键的候选。上排为两版实际骨架及手部表面，下排跟随同一道具。CPU 重绘实际整帧数据，正反两片各 52 帧，半速片取两段共 32 帧。红色数字表示到下一帧的预测风险。

24 fps，F0 至 F51。每帧使用私有 Unity Player 实际采出的四手和道具三角面。每两个整帧之间，额外检查相同顶点按直线移动时的相交。**这是一种帧间预测。没有在 Unity 采到这些小数帧，也没有假定骨骼一定走直线。** 只检查四手对道具和六组手间组合，未覆盖袖口、身体、同一只手的自碰、遮挡或软组织形变。

| 可编辑包 | 实采整帧相交 | 线性扫掠发现的区间 | 未决 |
|---|---:|---|---:|
| [交付罗盘](~/Documents/ZaojingReview/CinePhysics-1213/core/project/review08/0-avoid.directorpack) | 0 | 无 | 0 |
| [交付杯子](~/Documents/ZaojingReview/CinePhysics-1213/core/project/review08/1-avoid.directorpack) | 0 | F19→20 接收者左手皮肤与杯身，F28→29 递出者右手指与接收者左手皮肤 | 0 |
| [可选杯子副本](~/Documents/ZaojingReview/CinePhysics-1213/core/project/sweep/candidate-F02MAH/1.directorpack) | 0 | 无 | 0 |

两段分别找到 3342 和 2584 对在某时刻严格相交的不同三角面。这个计数在整段区间去重，不能解释成同一时刻相交数或穿透深度。[独立复核](~/Documents/ZaojingReview/CinePhysics-1213/core/project/sweep/witness-x5t1vj4q/samples.json) 用已有 Python 线段穿面方法在各自的见证时刻重测，5926 对全部复现。按 1/16 帧间隔取样，单次峰值分别为 173、116 对。每 1/4 帧取样会完全漏过第二段。

## 与交付版本的对应

发布目录是 `~/Documents/ZaojingReview/CinePhysics-1213/core/project`。罗盘交付包与 `early/validation-06gibi7p/early0-after.directorpack` 逐字节相同。杯子交付包与 `early/latecheck-9jgnkcop/early1-after.directorpack` 的压缩和 JSON 写法不同。逐项比较解包文档、全部附件名和附件散列后复用顶点，另核对原 Player 运行记录、倒序复核、逐帧手势和道具、状态文件和网格散列。散列用于识别本轮对应的数据，不能证明历史文件从未变动。

工作台在实际打开或确认副本后传入对应的文件 SHA-256，按完整工程和采样帧率校验。三个轻量 JSON 分别是 [罗盘](~/Documents/ZaojingReview/CinePhysics-1213/core/project/sweep/check-pcpicJ/0.json)、[交付杯子](~/Documents/ZaojingReview/CinePhysics-1213/core/project/sweep/check-pcpicJ/1.json) 和 [可选杯子](~/Documents/ZaojingReview/CinePhysics-1213/core/project/sweep/pass-NYlgwC/1.json)。编辑后若散列不符，就清掉旧标记并提示需重测。

```js
import {sweepRows} from './sweep/rows.mjs'
import {sweepPreview} from './sweep/pose.mjs'
import {proposedBytes} from './sweep/candidate.mjs'
import {undoCopy} from './early/candidate.mjs'

const rows=sweepRows(record,pack.signature,pack.doc.fps,pack.doc.duration)
const next=rows[tick].nextPairs+rows[tick].nextHandPairs
const preview=sweepPreview(pack.doc,plan.edits)
// 确认后另存，保留输入字节和当前包散列
const bytes=await proposedBytes(pack.bytes,plan)
const restored=await undoCopy(bytes,pack.bytes,plan)
```

`rows[tick]` 中的 `pairs`、`handPairs` 是当前整帧的手对道具、手对手计数。`nextPairs`、`nextHandPairs` 是到下一帧的开区间，末帧均为零。`uncertain` 汇总该帧及下一区间未能判定的对数，需人工复核。事件中的 `first` 和 `last` 是所找到见证样本的最早和最晚比例，不代表精确进入或退出时刻。接口做结构校验，报告需来自宿主可信记录。

## 退手复核

[姿势计划](~/Documents/ZaojingReview/CinePhysics-1213/core/project/sweep/candidate-F02MAH/1.plan.json) 在交付杯子上只追加接收手腕的两个标准缓动键。按出现风险的区间搜索手臂和腕部，筛除整帧或区间有风险、局部腕转偏离超过 8° 或掌垫偏离超过 6 毫米的试验。这两个上限是本轮筛选值。最终只接受局部手腕键。一个虽能避让却造成约 111° 腕转偏差的方案已经排除。

[重开报告](~/Documents/ZaojingReview/CinePhysics-1213/core/project/sweep/pass-NYlgwC/1.audit.json) 记录了输入包和重建包散列。重开后复测全部 52 帧和 51 个区间。只有接收者 F15–23、F26–33 有变化。另一方两手、接方另一只手、道具、F24 交接、F35 最后持有和 F36 起释放保持原值。倒序复核包含手、肩肘、道具和持有归属，未重复导出第二套倒序蒙皮。

全段接收手的最大单帧世界腕转从 40.37° 降至 39.85°，相对前臂转角从 28.09° 升至 28.78°，最大腕弯从 54.95° 升至 55.59°。两版同帧对照，肘、腕、掌垫最大偏移分别为 0.85、3.10、4.70 毫米。保留原方案和新副本供审片选择。

## 方法和边界

[Wang 等的连续碰撞检测论文](https://continuous-collision-detection.github.io/tight_inclusion/) 和 [Tight Inclusion 公开仓库](https://github.com/Continuous-Collision-Detection/Tight-Inclusion) 提供了线性顶点轨迹与区间细分的依据。[IPC Toolkit](https://github.com/ipc-sim/ipc-toolkit) 区分线性与非线性路径。这里独立实现了双精度分离轴和保守的区间排除，没有采用论文的精确谓词或第三方模型。

同一时间区间内若某固定轴在两端都同向分开两组三角形，那么任意顶点对在该轴的有符号距离也是线性的，整段都分开。先用包围盒树在三个坐标轴上裁剪可能重叠的时间，再试中点法线、两面边的叉积及面内分离轴。无法排除时检查中点的严格穿面，否则递归细分。每对最多 18 层、512 次检查，距离保护量为 1e-10 米，裁剪比例扩张为 1e-12。退化、共面、只碰到边界或用尽预算且未找到严格交叉的情况保留未决。浮点数舍入没有形式化证明。时间细分仅针对线性轨迹，不限制真实骨骼曲线与端点连线的偏差。

## 复现

需要 Windows 本机 Node、.NET 10、Python、NumPy、SciPy 和原有离线工程。追加实采时需要项目已有的 Windows Player 和 [专用探针的构建环境](../player/README.md)。所有输出在 C 盘新目录。以下参数标记本轮目录，重跑时换成上一步新打印的目录。每次运行顺序使用单个 CPU 进程，不启动服务。

```powershell
$p = 'MapStudio/physics/core/project/sweep'
$env:TEMP = $env:TMP = $env:MAP_DIST = "$HOME/Documents/ZaojingReview/CinePhysics-1213/core/project/sweep"
node --single-threaded "$p/run.mjs"
python -B -X utf8 "$p/witness.py" check-pcpicJ
python -B -X utf8 "$p/search.py" check-pcpicJ
python -B -X utf8 "$p/search.py" check-pcpicJ engine-82ifqnse arms
python -B -X utf8 "$p/search.py" check-pcpicJ engine-82ifqnse refine
node --single-threaded "$p/select.mjs" check-pcpicJ trial-vdu6rw07 trial-04pukk9b trial-1poghopp
python -B -X utf8 "$p/reopen.py" candidate-F02MAH engine-82ifqnse
node --single-threaded "$p/finish.mjs" check-pcpicJ reopen-j6kaxb7b
node --single-threaded --test --test-isolation=none "$p/sweep.test.mjs"
python -B -X utf8 "$p/render.py" pass-NYlgwC 1
python -B -X utf8 "$p/movie.py" views-5_8sb_zm
```

新测试目录可用 `SWEEP_CHECK` 和 `SWEEP_PASS` 指定。六项 C# 检查及六项 Node 测试通过，覆盖非中点接触、倒序、共面未决、末帧、两件真实包的对应关系、错误项目拒绝、预览、确认、撤销和重开。实测原两包校验与扫掠分别耗时 6.41、8.89 秒，另计编译和 Player 采样，属于离线复核。
