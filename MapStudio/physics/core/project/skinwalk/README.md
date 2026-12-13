# 木箱与演员最终蒙皮逐帧核对

两段推箱首碰都应从 **第 25 帧** 回看。两位演员的左靴已经与木箱表面相交，关节球在第 26 帧才首次报告碰物。移动木箱后的两份对照均未检出相交。

## 复拍

从 `MapStudio/physics` 执行。需要项目自带的 Unity Windows Player、本机 Unity 编译器、.NET SDK 8 或以上、Python 3.10 或以上，以及已有的 NumPy 和 SciPy。路径继承 [Player 采样工具](../player/run.py) 的配置。命令只在实测根的 `project/skinwalk/` 新建运行目录。整批使用同一份隔离 Player，串行运行。

```powershell
$r = Join-Path $HOME 'Documents/ZaojingReview/CinePhysics-1213/core/project/contact/review08'
python -B core/project/skinwalk/measure.py "$r/0-on.directorpack" "$r/1-on.directorpack" "$r/0-off.directorpack" "$r/1-off.directorpack"
python -B core/project/skinwalk/test_skinwalk.py
```

修改后的作品可以直接换成新的文件路径。默认选择唯一有运动轨的道具。指定 `--prop 道具ID` 可以检查静态道具或从多个道具中选择一件。叠放时按道具 ID 分批检查。一次只计算演员与目标道具的表面关系。

也可以分步执行。前一步输出的目录名作为后一步的参数。已有 `sample-*` 时可以直接重算，不需重启 Player。

```powershell
python -B core/project/skinwalk/sample.py "$r/0-on.directorpack" "$r/1-on.directorpack"
python -B core/project/skinwalk/audit.py sample-zx334j1m
python -B core/project/skinwalk/verify.py audit-6gpjo5ii
```

- `sample.py` 复用现有隔离脚本和未改变的采样器缓存。每次把输入复制到独立目录，调用真实 `OpenPackagePath` 和 `Seek`。仅私有播放器接入探针。禁 GPU，使用 NullGfxDevice、CPU 蒙皮与单个作业工作线程。对启用的网格逐帧执行 `BakeMesh` 或读取静态顶点，再转到世界空间。倒放时逐字节比对每个顶点，输入包重新验哈希。
- `audit.py` 和 `Distance.cs` 用三角面包围盒树排除确定更远的面。对剩余候选计算两向点到面、边与面的穿越、边到边和端点距离。共面接触和退化边也计入。每帧保留每个演员、材质、解剖分区的最短间隙和最近点，另存所有距离不超过 1 纳米的面编号对。距离使用双精度，源顶点是 Unity 单精度。
- `verify.py` 重新从全身面集合筛选候选，调用项目原有的 [三角面算法](../../../grasp/clearance.py) 逐帧比对相交集合，复核每组报告的最近三角面及最近点。第二种方法没有重新穷举所有远处分离面来验证最小性。
- `test_skinwalk.py` 校验多道具选择、无运动轨的指定道具、左右脚切换、不同帧率、共面接触、非共面穿越与明确的正间隙。编译测量器时也会执行六组两向距离测试。

## 实测

实测根为 `~/Documents/ZaojingReview/CinePhysics-1213/core/project/skinwalk/`。输入取自相邻的 `contact/review08`。下表按 24 fps，F0 至 F71，单位毫米。相交时表面间隙为零。各行的相交对数按帧累计。

| 作品 | 最小间隙及首次帧 | 相交区间 | 相交帧数 | 相交面配对数 |
| --- | --- | --- | --- | --- |
| 0-on，Einar | 0，F25 | F25–28、43–53、61–63 | 18 | 5962 |
| 1-on，Sintel | 0，F25 | F25–28、50–52、61–64 | 11 | 1531 |
| 0-off，Einar | 430.366，F19 | 无 | 0 | 0 |
| 1-off，Sintel | 477.589，F35 | 无 | 0 | 0 |

Einar 在 F24 的间隙是 36.54 毫米。左侧靴底 3875 对、靴面 905 对、裤布 1105 对、金属件 77 对。裤布相交出现在 F25–27 和 F44–53。F51 共 661 对。皮肤材质最近 977.94 毫米，发生在 F54。

Sintel 在 F24 的间隙是 37.88 毫米。左靴 1378 对、金属件 103 对、皮带 50 对。F63 共 283 对。左胫最近 18.73 毫米，发生在 F62。皮肤材质最近 269.19 毫米，发生在 F22。该角色的皮靴只有一个材质，未将鞋底与鞋面拆开计数。

四包共 288 帧，倒放顶点逐字节一致。两种算法得到相同的 7493 个相交面配对，独立复核 18144 组最近三角面和世界点。表中数值涵盖每个作品帧。未检查两帧之间的连续路径、完全包裹而表面不交的实体、衣料自碰或演员之间的接触。无光栅化，皮肤按网格材质统计，无法判定某一机位露出的像素。相交对数与网格密度有关，不能代表穿入深度。

## 证据与读取

| 路径 | 内容 |
| --- | --- |
| `sample-zx334j1m/run.json` | 四包次序、哈希、正反向结果、采样器和运行耗时 |
| `audit-6gpjo5ii/summary.json` | 各作品、分区与材质的最小间隙、最近帧和相交帧列表 |
| `audit-6gpjo5ii/walk-0.jsonl` 等 | 每行一帧，`results` 顺序对应同名 `.labels.json` 的 `groups`。每组含 `gapMm`、最近面 `near`、世界最近点 `points`、全部相交对 `pairs` |
| `checked-z_8u7tsc/frames.csv` | 288 行逐帧总览，含两脚与两胫的独立间隙 |
| `checked-z_8u7tsc/checked.json` | 两套算法配对检查和最近点误差 |
| `tests-fzq5m8s5/` | 独立小场景输入、输出和距离测试日志，另测坐标转换、非均匀缩放及错误输入 |
| `sample-divp77ez/`、`audit-x51pk52l/`、`checked-88znqlnj/` | 一键复测 0-on，命中私有 Player 缓存，世界顶点文件和逐帧 JSONL 与首次运行逐字节相同 |

在 `skinwalk` 源码目录导入 `cloud.py`，将 `cache` 设为本轮采样目录。顶点和关节为 Unity 世界坐标，Y 向上，单位米。转到本项目右手坐标时翻转 X。索引均从零开始。

```python
from cloud import Cloud
import numpy as np
c = Cloud(cache / "walk-0")
left = c.points(25, "LeftFoot")
all_left_shins = c.world[:, c.zones == 3]
ankles = c.joints[:, c.names.index("Einar/LeftFoot")]
triangles = np.vstack(c.chunks)
actor_face, crate_face = c.world[25, triangles[[130859, 601635]]]
```

`.world` 是小端 float32 的帧、顶点、XYZ 连续数组。`.top` 按同名 JSON 的 `parts` 顺序存每件的 `vertexCount` 个 uint8 分区，随后为各子网格的局部 int32 三角形索引。分区 0 为其他，1、2 为左、右脚含脚趾，3、4 为左、右胫去除脚。用四个绑定权重按骨骼子树汇总，顶点取最大权重分区。面按三个顶点多数归属，三者各异时取较大的分区编号。完整 Player 复核的分区只用于归类，检查范围包含所有材质和未归入四个分区的面。全局面编号按 `GetTriangles` 的原顺序接续，`.labels.json` 的 `parts` 可查回渲染器、材质和原子网格。

## 只换道具轨，不启动播放器

适合筛选同一演员、同一动作、同一走位与同一道具几何的刚体候选。改动演员姿势、走位、采样率或网格后要重新采样。结果只覆盖分配给双脚和两胫的面。每次将试拍目录下的 `i-*.json` 对到 `walk-i` 的演员。输入是逐帧数组或含 `frames` 的对象，每项有相同的 `id`、自零连续的 `tick`、`position`、`rotation` 和 `scale`。根节点使用 SDK 右手系米、XYZ 三轴缩放及 XYZW 四元数。数据必须与采样的作品帧对齐。

```powershell
$project = Join-Path $HOME 'Documents/ZaojingReview/CinePhysics-1213/core/project'
$trials = Join-Path $project 'motionfit/test-jZPSBE'
python -B core/project/skinwalk/offline.py sample-zx334j1m "$trials"
python -B core/project/skinwalk/offline.py sample-zx334j1m "$trials" --glob "0-0,240.json"
python -B core/project/skinwalk/offline.py sample-zx334j1m "$trials" --baseline "$project/contact/replay-Xq62VW" --reference audit-6gpjo5ii
```

脚本用采样首帧的真实木箱网格、世界位姿和原包缩放反解模型局部顶点。把试拍逐帧位置的 X 取反，四元数的 Y、Z 取反，先缩放再旋转平移。所有候选保留原始全身面 ID。中间顶点缓冲按演员复用，最终只留分区索引、每组结果、各帧的最近三角面和相交对。

本轮目录 `offline-yzhfd38v`。总表 `summary.json` 的 `first` 为首个相交帧，无相交时为 null。`hitFrames`、`pairs`、`hitTicks` 分别是相交帧数、累计面配对数和各相交帧的计数。每组的 `*.frames.json` 记录逐帧四分区及整体最近距离，`*.jsonl` 记录每帧每组材质的最近点和相交面 ID。原版回归 ref-0、ref-1 覆盖 144 帧和 2376 个材质分区样本，与 Player 的相交面集合逐帧一致。最大全局顶点偏差 0.000269 毫米以内，最大分区间隙偏差 0.000214 毫米以内。

| 试拍设置 | Einar 最近间隙及帧 | Sintel 最近间隙及帧 |
| --- | --- | --- |
| 0 毫米，240 Hz | 12.880 毫米，F26 | 27.400 毫米，F62 |
| 1.5 毫米，240 Hz | 13.817 毫米，F26 | 25.407 毫米，F62 |
| 1.5 毫米，480 Hz | 13.485 毫米，F26 | 29.500 毫米，F61 |
| 1.5 毫米，240 Hz，移开 0.85 米 | 430.366 毫米，F19 | 477.589 毫米，F35 |

八组的相交帧数和相交对数均为零。零余量的两段在代理报告首次碰物的 F25，帧末仍分离 34.614 与 29.385 毫米。现有采样只提供作品帧末端的网格，无法判断相邻作品帧之间的物理子步是否发生短暂接触。
