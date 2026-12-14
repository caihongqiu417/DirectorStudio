# 手套指根的协同避让

**适合作为导演可撤销的预览。** 保持已实采的拇指与食指局部键，另转动中指、无名指和小指的第一节。两件作品 F3–20 五指之间的十组配对在整帧和四分之一帧采样上均为零。手套收口仍与同指皮肤交叉，杯 F14 的食指手套自身折叠增多。不能把此结果表述为整只手没有穿插。

[正面原速](~/Documents/ZaojingReview/CinePhysics-1213/core/project/glovefit/native-yklaj2in/front.mp4) · [反面原速](~/Documents/ZaojingReview/CinePhysics-1213/core/project/glovefit/native-yklaj2in/back.mp4) · [原生复核摘要](~/Documents/ZaojingReview/CinePhysics-1213/core/project/glovefit/native-yklaj2in/summary.json)

视频按 24 帧每秒依次播放两段 52 帧作品。左上画原始走位，右侧两列使用同一机位，分别展示双指和五指两次原生实采。指根放大图使用未调整手指前的共同手部坐标系，隐藏道具，红线透视显示五指之间的交线。下方数值来自当前整帧。两次采样都由私有 CPU 播放器生成，视频用实采顶点在 CPU 上重新画出。

## 从哪里来的

先查 [ContactOpt 的手物接触拟合](https://arxiv.org/abs/2104.07267)、[Li 等关于接触的论文](https://ipc-sim.github.io/) 和 [IPC Toolkit](https://github.com/ipc-sim/ipc-toolkit)。这次沿用本地 `fingertarget` 的局部旋转与蒙皮代码，以有限姿势候选和三角面复核处理已有相交。没有引入外部模型、库或重做软体仿真。

按原始 GLB POSITION 和采样导出的材料、指别、三角面顺序复查。绑定姿势已存在 80 对异指相交。用原生采集的 raw 局部转角反推握持前姿势，同样得到 80 对。持有中 F9 的原始蒙皮为 148 对。交线长度只代表线段累计值，不能解释为穿透深度。

|姿势|拇指与食指|食指与中指|中指与无名指|无名指与小指|
|---|---|---|---|---|
|原模型绑定|0|23|38|19|
|按 raw 重建|0|23|38|19|
|原生握持 F9|17|33|73|25|
|本轮两件 F9|0|0|0|0|

食指与中指的相交面主要由这两根第一指骨共同驱动。单独转中指会挤压无名指。以 F12 为例，罗盘从双指版 98 对增加到 136 对，杯从 120 对增加到 225 对。该失败对照是保持双指不变、仅叠加中指第一节的几何重算，保留在每件 `.origin.json` 的 `middleOnly`。最后按相邻关系依次给三根指骨搜索外展、屈伸和小幅轴转。先看食指最靠向中指的时刻，再检验整个活动区间。以局部转角和侧扭量小的候选优先。初选只判断相邻手套片，最终在完整原生网格上检查所有指别组合及物体。

## 结果和取舍

同手按 1 拇指、2 食指、3 中指、4 无名指、5 小指共十个无序组合计相交面配对。0 是掌区。剔除共享点和原位置相同的接缝。旧版只追踪与拇指或食指有关的七组，不能用旧报告的那一列代替十组。此处已按同一十组口径重算两次实采。

|实际作品|F12 五指间相交前后|F12 拇指、食指候选面距实物 mm|整段四手与道具最小间隙 mm|预测与实采最大顶点差 mm|
|---|---|---|---|---|
|0 罗盘|98 → 0|1.319031、1.116187|0.355902|0.000732|
|1 青釉杯|120 → 0|1.342466、1.310840|0.254641|0.000737|

- 每件 F3–20 包括 18 个整帧和 17 个相邻区间各 3 个线性插值时刻，共 69 个时刻。五指间共检 690 组，未测到相交。插值只覆盖这些采样点。原生完整 52 帧的四手与道具另做十组距离和 51 个间隔的顶点线性扫掠，两件均无报警。各自 52 帧的宿主倒序复测已完成。
- F9–14 两个指腹候选面到道具的三角距离与双指原生采样在报告精度内完全相同，掌垫偏移为零。最远仍为 F14 的 2.403257 和 2.295836 毫米。不能证明物体承重或用力。
- 邻指最高局部转动 26.301 度，最大相邻变化 8.767 度。手指展开幅度可见，导演宜复看散开的指形。两件均为同一递出演员。换位与镜像检验变换前后骨链、局部增量和最终蒙皮的一致性，结果误差小于 0.000001 毫米。未实采另一个骨架。倒序从未改动帧重算蒙皮后，与九键实际顶点最大差 0.000748 毫米。原生世界指骨最大误差 0.000251 毫米和 0.000048 度。
- F1–2 和 F21–22 仅逐步开合，罗盘异指整帧仍有 69、32、32、69 对，杯 61、28、28、61 对。F0 与 F23 起保持原动作，F24 交接和 F36 松手未改，30 个无键帧的实际网格和整身骨架与上一版相同。
- **同一根手指的手套与皮肤收口依然重叠。** 绑定姿势 344 对，改动段原 355 对、现在 353 对。罗盘 F14、F15 的食指与掌缘仍有 8、3 对。杯 F13、F14、F15 食指根部同材质自交从 2、1、3 对增至 4、6、4 对。F14 交线累计约 3.49 毫米。收口、掌缘和同材质折叠这一组数字按整帧统计，不含在十组异指成绩内。

## 接入

输入输出都用 `cine/finger-target@1`。保留原 `copy` 和 `source` 摘要。原生接口见相邻 `glovehost`，旧版只接受六键的宿主需要显式增加三键、九键两种集合。编号 `d.j` 中 d 从拇指 0 到小指 4，j 从近节 0 到末节 2。

|帧段|关节 ID|
|---|---|
|F0 与 F23 起|空|
|F1–2、F21–22|2.0、3.0、4.0|
|F3–20|0.0、0.1、0.2、1.0、1.1、1.2、2.0、3.0、4.0|

帧段来自已通过的双指键和交接前可用时长。每次 Seek 先还原上一帧临时姿势，完成原始动作、交接与 PreviewFit 后，用 `app.Stage.FingerMap(cue.giver,cue.giverHand)` 取得当前握姿对象。核对作品、轨道、角色、手别、帧号及所有局部 before 再一起写。Unity xyzw 使用 `fingers[d].joints[j].localRotation = (key.before * key.delta).normalized`。不要累乘、翻转坐标或写入原件。关闭预览恢复当前帧原有局部姿态。若需保留，应通过工作台确认并保存独立轨道。

## 复现

下列命令在仓库根运行。需要已有的本地采集目录、Casting、Python 3.14、NumPy、SciPy 和 .NET 10，绘片另需 Pillow 和 FFmpeg。源码不调用引擎。每次求解或检查都新建目录。要检查现有原生采样，必须选择与 receipt.json 匹配的原始候选目录。比较和影片只能写往本次新建的核验输出。

```powershell
$p='MapStudio/physics/core/project/glovefit'
$r='~/Documents/ZaojingReview/CinePhysics-1213/core/project'
$o="$r/glovefit"
$fit="$o/fit-0m04a7hr"
$job="$r/glovehost/host-9gzz8fgl"
$env:TEMP=$env:TMP=$env:MAP_DIST=$env:DOTNET_CLI_HOME=$o
$env:PYTHONDONTWRITEBYTECODE='1'
$env:OPENBLAS_NUM_THREADS=$env:OMP_NUM_THREADS='1'
python -B -X utf8 "$p/test_glove.py" $fit "$o/native-yklaj2in"
python -B -X utf8 "$p/solveglove.py" $r
python -B -X utf8 "$p/checkglove.py" $r $fit
python -B -X utf8 "$p/checkglove.py" $r $fit $job
$new=(Get-ChildItem $o -Directory -Filter 'native-*' | Sort-Object CreationTime -Descending | Select-Object -First 1).FullName
python -B -X utf8 "$p/compare.py" $r $fit $job $new
python -B -X utf8 "$p/test_glove.py" $fit $new
python -B -X utf8 "$p/filmglove.py" $r $job $new
```

原始采集为 `holdhost/play-uqau3gyg`，双指原生对照为 `fingerhost/host-ev_8nu2x`，本轮候选为 `glovefit/fit-0m04a7hr`。只算几何的结果在 `glovefit/check-_56tiipy`。正式核验在 `glovefit/native-yklaj2in`，按 0、1 编号。每件 check 文件含逐帧与帧间结果，origin 文件含绑定原型、各组控制权重、失败对照、世界骨架、镜像和倒序复核。
