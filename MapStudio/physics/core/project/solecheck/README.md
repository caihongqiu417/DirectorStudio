# 山道排练鞋底复核

在 MapStudio/physics 下用 Python 和 NumPy 复算。过程只读实际播放器回采、导演作品副本和工作台导出的镜头，不调用播放器。实测使用 Python 3.14、NumPy 2.4.4、CPU 单进程。下面的 $core 指向本机取证根目录下的 core。

~~~powershell
$env:OPENBLAS_NUM_THREADS='1'
$terrain = "$core/project/terrain"
$take = "$core/grade/portui/run-BkltDR"
$out = "$core/project/solecheck"
python -B core/project/solecheck/test_check.py
python -B core/project/solecheck/check.py "$terrain/play-u0po_yms/0-before" "$terrain/build-MtFyR2/0-before.plan.json" "$take/0-before.take.json" $out
foreach ($v in '0-before','0-after') {
  python -B core/project/solecheck/check.py "$terrain/play-3lim2ezx/$v" "$terrain/build-yFs1yB/$v.plan.json" "$take/$v.take.json" $out
}
~~~

首个位置参数省略扩展名，脚本由同名前缀读取 .bin、.json 和 .directorpack。可用 --pack 指向另一份含相同演员的导演作品。每次在输出目录新建 check-*，summary.json 提供各承重窗和全段统计，frames.json 保留每帧每只脚、两块地面各自的最低间隙、演员和路面三角面编号、接触位置、骨点目标与实测值。所有编号从 0 开始。XYZ 用 SDK 右手系，Y 向上，单位米。MM 后缀的数值单位为毫米，间隙为负代表穿入。

## 量法

- 校验原作 SHA-256、帧数、帧率、骨点、演员 GLB 文件摘要、首帧顶点和三角索引。根据 GLB 的 JOINTS_0、WEIGHTS_0 和皮肤关节名称识别每脚顶点与对应三角网格。首版每脚 98 点，第二版每脚 832 点，检查未依赖鞋在网格中的顺序。
- 由 metadata.port.geometry 取回采中所有静态路面和地形网格。对每对投影重合的鞋面与地面三角形，沿 Y 的高差在重合区域中是线性的。计算鞋顶点投影、地面顶点反投影、两组边的 XZ 交点，在这些位置中取最小高差，等价于比较鞋底与其下方可见最高表面。lowestGapMM 记录最低 Y 顶点相对同一 XZ 处地面的间隙，minVertexGapMM 是所有顶点中的最小间隙，gapMM 包含三角形内部。面交时 vertex 可以为空，按 shoeFace、floorFace 与 shoeXYZ 定位。该量沿竖直方向，不能代表最短空间距离或接触力。
- 用 metadata.grade.supports 的闭区间分左右脚。承重首帧选取与最低顶点间隙相差不超过 0.5 毫米的同一批鞋底点，整个时段追踪相同点索引。maxDriftMM 是相对首帧的最大单点水平位移，bandDriftMM 是同一批点的质心水平位移。每帧另列脚跟、脚尖与工作台目标的三维偏差，以及扣除 rig.heel、rig.toe 后与地面的有符号间隙。原走位 0-before 另对照 grade/port/run-2MjdOs/0-port.trace.json，248 个脚帧的左右承重标记和两个目标一致。
- 仅适配当前单骨绑定、每脚网格独立的排练演员和静态地面，输入不符就报错。两地面中忽略竖直投影退化的面。按作品实采帧测量，没有插帧或渲染遮挡判定。活动期最大离地包含正常摆腿，须与承重期分别看。

## 首两轮结果

每条为 24 帧每秒、124 帧、左右共 248 个脚帧。0-before 的 8 个承重窗共 97 个脚帧。表中数值为竖直穿入深度，取正值，单位毫米。

| 版本 | 承重最深 | 全段最深 | 穿入大于 1 毫米的脚帧 | 证据目录 |
| --- | --- | --- | --- | --- |
| 原鞋原走位 | 8.823 右 F18 | 8.823 右 F18 | 116 | check-4ec4jnar |
| 两球相切原走位 | 1.844 右 F18 | 2.915 右 F73 | 14 | check-9r1zoknm |
| 两球相切改走位 | 0.599 右 F19 | 0.599 右 F19 | 0 | check-2e0ovvpv |

三份回采中，承重时同一批鞋底点水平位移均小于 0.002 毫米，脚跟和脚尖扣除 45、20 毫米代理半径后的地面间隙绝对值均小于 0.001 毫米。原鞋 F18 右脚顶点 1629 向下伸出骨轴 31.14 毫米，该点 XZ 下方的路面距离骨轴只有 22.31 毫米。两球相切版保留了两端的目标高度，但长三角形会横跨路面折线。F73 右脚面 6093 与路面 384 的投影边相交，在交点穿入 2.915 毫米，只看顶点则会得到悬空 0.404 毫米。应根据脚长和鞋底半径在两相切环之间适量收进足弓，保留两端接触和原步态，再逐帧复核。

## 增加足弓后的六份实际回采

沿用上方变量，使用同一检查脚本。

~~~powershell
foreach ($v in '0-before','0-after','1-before','1-after','2-before','2-after') {
  python -B core/project/solecheck/check.py "$terrain/play-sptcxsj8/$v" "$terrain/build-xNagIP/$v.plan.json" "$take/$v.take.json" $out
  if ($LASTEXITCODE -ne 0) { throw "复核失败 $v" }
}
~~~

新版在两相切环之间的 20%、50%、80% 处增加三圈，并根据脚长和半径将足弓收进，本次收进 3 毫米。每脚 928 点，1852 面。下面是实际回采的竖直穿入深度，单位毫米。脚点水平位移为承重时段内最大值。

| 导出 | 承重最深 | 全段最深 | 脚点水平位移 | 证据目录 |
| --- | --- | --- | --- | --- |
| 0-before | 0.463 右 F55 | 0.477 右 F43 | 0.001916 | check-rgq5yi2y |
| 0-after | 0.328 右 F53 | 0.351 右 F42 | 0.001922 | check-c2ykvh2z |
| 1-before | 0.328 右 F53 | 0.351 右 F42 | 0.001922 | check-22vnqyip |
| 1-after | 0.328 右 F53 | 0.351 右 F42 | 0.001922 | check-l5h_f8y8 |
| 2-before | 0.328 右 F53 | 0.351 右 F42 | 0.001922 | check-pf7d57e1 |
| 2-after | 0.328 右 F53 | 0.351 右 F42 | 0.001922 | check-vg8796kw |

六份共 1488 个脚帧，承重 582 个脚帧，未发现竖直穿入超过 1 毫米。0-before 的右 F18、F73 降至 0.116、0.433 毫米，承重时最大离地 0.010 毫米。六份作品摘要各异。后五份的实采 19 骨点、演员全身顶点和逐帧鞋底结果分别计算 SHA-256 后均一致，因此这次只覆盖两种演员走位。结果仍有亚毫米穿入，且没有验证其他鞋型、其他动捕或采样帧之间的接触。

## 确认脚掌推物前后

~~~powershell
foreach ($v in '3-before','3-after') {
  python -B core/project/solecheck/check.py "$terrain/play-sl0z95b0/$v" "$terrain/build-JiNVaU/$v.plan.json" "$take/$v.take.json" $out
}
python -B core/project/solecheck/pair.py "$terrain/play-sl0z95b0" "$terrain/build-JiNVaU" $take 3-before 3-after
~~~

两份计划和导演工程中的演员均为 visitor。实采 19 个关节、承重窗与两块地面逐项相同，演员资产摘要不同。3-before 的演员有 2058 个点，每脚 98 个，最大穿地 8.823 毫米，右脚 F18，见 check-octpu954。3-after 的演员有 3718 个点，每脚 928 个，承重最深 0.463 毫米，右脚 F55，全段最深 0.477 毫米，右脚 F43，见 check-qtss483h。两份分别量脚底到地面的间隙，鞋网格不同，不能将前后鞋顶点逐个相减。

pair.py 复用相同的读取和校验过程，按演员 ID、物件 ID 匹配，结果仅输出到控制台。箱子、挡板的三角索引和点数前后一致，同索引点在同帧的位置差最大分别为 6.102 毫米 F26 和 7.472 毫米 F40。这两项是物件表面位移差，无法据此确认哪一帧受到脚掌冲量。脚掌推物和排练鞋型同时改变，单独验证推物效果还需固定演员鞋网格。
