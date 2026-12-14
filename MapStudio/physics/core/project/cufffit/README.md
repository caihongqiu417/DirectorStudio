# 肩带跟随后的袖口与手套

退手并伸肘时，肩带跟随版 EX3 降低了肘转峰速。与上轮 EX2 相比，罗盘 F29 和 F30、杯 F28 和 F30 的袖边对手套各增加两对严格相交的三角面。本轮保留 EX3 的肩、肘、腕点和手部世界朝向，尝试绕两段骨轴小幅旋转。两件均为原本成功的正常交接。末次接触前不调整，F24 交接保持原样。

## 播放器回读

独立核查 [本轮另存工程和实采](~/Documents/ZaojingReview/CinePhysics-1213/core/project/cuffhost/host-m9ty0g_f)。两件各 52 帧、24 帧每秒，世界骨架每帧 99 个关节。上一版 EX3 轨中，只有授权帧的两段世界旋转与新增的摘要字段变化。锁骨姿势、肩点、接收方、其余三手状态和道具位姿、归属、接触字段保持一致。

| 实采 | 罗盘 | 杯 |
|---|---:|---:|
| 肘相对角速峰值 | F31，575.495°/秒 | F32，575.471°/秒 |
| 肘点最大差值 | 0.000108 毫米 | 0.000127 毫米 |
| 腕点、腕朝向最大差值 | 0.000191 毫米、0.0000254° | 0.000169 毫米、0.0000193° |
| 掌垫最大差值 | 0.000319 毫米 | 0.000292 毫米 |
| 递出腕严格相交对数 | 1346 | 902 |
| 四腕合计 | 11986 | 10456 |
| 递出手蒙皮顶点最大变化 | 0.272 毫米 | 0.155 毫米 |
| 前臂蒙皮顶点最大变化 | 0.968 毫米 | 0.553 毫米 |

两件共 45 个完整作品帧有四腕蒙皮。改动的 11 帧中，给方主腕实际相交的三角面编号组合与预测完全匹配。实采交界候选面的顶点与预测差值小于 0.000509 毫米。其余三腕和改动段外的两侧网格均与先前逐点重数的 EX3 数组完全相同。独立 Python 计数与 C# 按帧、腕侧、材质逐项相同。罗盘 F29、F30、杯 F28、F30 恢复 EX2 的袖边对手套计数，罗盘 F31 比 EX3 再少两对。按面编号计算，两件仍出现了 6 和 1 对新组合，原有的大量相交和未决仍保留。

[逐骨实测](~/Documents/ZaojingReview/CinePhysics-1213/core/project/cufffit/native-6x8_1d4f) · [四腕面号复核](~/Documents/ZaojingReview/CinePhysics-1213/core/project/cufffit/surface-e2iodous) · [对照 C# 检查结果](~/Documents/ZaojingReview/CinePhysics-1213/core/project/cufffit/cross-p_c5klqf/checks.json)

## 接入

[两件完整角度轨](~/Documents/ZaojingReview/CinePhysics-1213/core/project/cufffit/residual-hwwfbu9h) 每份含 52 帧。文件名为 `0.twist.json`、`1.twist.json`，0 对应罗盘，1 对应杯。格式与 [之前的轴扭方案](../twistplane/README.md) 一致。这里是**相对已采 EX3 的剩余调整量**，以 `copy` 绑定该份 EX3 工程的 SHA-256，绝不可叠到其他版本。每帧以未加此层的姿势为起点，关闭本层即可撤销。

```json
{"copy":"…","frames":[{"tick":0,"upperRadians":0,"forearmRadians":0}]}
```

在 Unity 世界 xyz 数值下，先取肩到肘、肘到腕的单位向量。正号用标准叉乘的 Rodrigues 旋转。将两个轴角分别左乘到原上臂和前臂的世界朝向，先设置上臂，再单独恢复前臂的目标世界朝向，最后恢复腕世界朝向。改用 SDK 右手系时镜像 X，两个角度均取反。使用适配器 [prepare](../cuffhost/index.mjs) 时应传入 EX3 工程和本次 `.twist.json` 的原始字节。新轨在 `residual` 记录上一包与角度文件的摘要，保留原 EX3 肩带键。只允许修改递出方 `nextAq`、`nextBq`。

## 几何与求解

实采覆盖罗盘 F14–37、杯 F18–38，两轮各四腕。先按演员、腕侧和材质划分，逐帧重算三角形边穿过另一三角形内部的配对。只在本轮 EX3 采到肩带改动的帧内求解。允许角从实际几何和时间连续性取交集，不按物件或帧号决定转动。

1. 从移肘前后的两轮实际蒙皮拟合每个顶点的前臂局部向量 `b`。以 EX3 实测顶点为基准，按 `(R试算 − R原) b` 预估位置差。交界附近的候选面用留出数据和 EX2 到 EX3 的实测变化校验。最大误差小于 0.00184 毫米。模型忽略上臂的混合权重，适用范围仅为腕缝附近。
2. 以最大试转角的弦长外扩三角面包围盒，先保留有可能相接的面。按 −5° 至 +5°、0.05° 一格试转前臂，计算每种材质配对的相交数量。实际搜索只保留绝对角不超过 1.2° 的格点。非零角向两边各试三格，要求计数保持一致。与 EX2、EX3 同帧分别比较，每组材质的数量都不能增加。
3. 上臂角度为 −0.6° 至 +0.6°、0.1° 一格。动态规划把每帧的允许角度连接成整段动作，惩罚局部突变和过大的调整量。限制各项角速度峰值，凡单帧角度增量超过 0.75° 的候选边都舍弃。肘相对转角上限取 576°/秒除以作品帧率，再减 0.02° 留作余量。此处的 576 是本轮排练目标。
4. 另查相邻旋转向量之差。杯的第一条可行路径把肩相对角的二阶差峰值提高了 0.00558°。冻结该峰涉及的连续三个上臂键后重算，第二条路径通过。失败原因保留在 `1.forecast.json` 的 `attempts`。

## 离线预测和换位

|项目|罗盘|杯|
|---|---:|---:|
|调整区间|F28–31|F28–34|
|上臂与前臂最大调整|0.5°、0.7°|0.3°、0.4°|
|肘相对角速，EX2 → EX3 → 试算，度/秒|758.532 → 576.970 → 575.495|717.089 → 576.747 → 575.471|
|前臂绕轴单帧峰值，EX3 → 试算|5.634° → 5.412°|4.608° → 4.558°|
|递出腕严格相交对，EX2 → EX3 → 试算|1356 → 1352 → 1346|912 → 906 → 902|
|四腕合计，EX2 → EX3 → 试算|11996 → 11992 → 11986|10466 → 10460 → 10456|
|EX3 后预计出现的新面编号组合和消失的组合|新增 6，消失 12|新增 1，消失 5|

峰值降低后仍有局部取舍。罗盘 F32 前臂轴扭增加 0.7°，杯 F28 前臂相对上臂转角增加 0.154°。两件的全片最大腕弯和肘点步长都由 EX3 基础动作决定。EX3 中罗盘 F22 腕弯仍为 76.38°，杯 F19 仍为 65.10°。

同一演员和服装交换两段标定，在 11 帧共 2211 个格点中，只有罗盘 F31 的 −3.85° 计数有差别，该角度不在实际搜索范围内。对场景绕竖轴转 37°、平移、镜像换侧，再分别按正放、倒放重求，选中的角度经反变换后完全一致。另将选中帧的真实网格镜像、旋转、平移后重新测算，得到相同的三角面编号。换角色或服装需重新标定。

**面数与面号分别核查。** 逐帧逐材质计数的八对增加预计可以消除。逐个面编号比对，仍有不同位置的面换成了新的相交组合。对通过稳定性和材料数量限制的格点分别枚举，忽略速度限制时，罗盘至少有 3 个新增组合，杯至少 1 个。此下界仅对当前离散角度及预测模型成立。罗盘采用的方案优先满足速度与连续性，未追求改变面编号最少。

参考 [四腕逐帧估算](~/Documents/ZaojingReview/CinePhysics-1213/core/project/cufffit/check-7xu8wm_u) 和 [编号组合筛查](~/Documents/ZaojingReview/CinePhysics-1213/core/project/cufffit/ids-ni61fvli)。同一编号指在已验证的同一拓扑、相同材质面序列中的序号。计数不能换算成穿透深度。共边和贴面等未决关系另列，EX2 与 EX3 两轮的四腕未决总数均为罗盘 51902、杯 45410。这里没有对袖口以外的身体、材质组内自交、子帧或最终着色可见度作结论。

## 复现

从仓库根运行。依赖原有 Python、NumPy、SciPy，以及相邻模块读取的本机私有存档。只用单进程 CPU。每条命令新建结果目录。示例变量指向本轮冻结结果，重算后可替换成该次终端打印的目录。

```powershell
$src='MapStudio/physics/core/project/cufffit'
$p='~/Documents/ZaojingReview/CinePhysics-1213/core/project'
$o="$p/cufffit"
[void][System.IO.Directory]::CreateDirectory($o)
$env:TEMP=$env:TMP=$env:MAP_DIST=$o
$env:OPENBLAS_NUM_THREADS=$env:OMP_NUM_THREADS='1'
$env:CUDA_VISIBLE_DEVICES='-1'
$grid="$o/grid-6trak_up"
$cross="$o/grid-c3ne8_u_"
$trial="$o/residual-hwwfbu9h"
$history="$o/check-7xu8wm_u"
python -B -X utf8 "$src/test_cuff.py" -v
python -B -X utf8 "$src/probe.py" $p
python -B -X utf8 "$src/probe.py" $p --other
python -B -X utf8 "$src/search.py" $p $grid
python -B -X utf8 "$src/validate.py" $p $grid $cross $trial
python -B -X utf8 "$src/identities.py" $p $grid $trial

$hostDir="$p/cuffhost/host-m9ty0g_f"
$native="$o/native-6x8_1d4f"
$surface="$o/surface-e2iodous"
python -B -X utf8 "$src/native_cuff.py" $p $trial $hostDir
python -B -X utf8 "$src/surface_cuff.py" $p $trial $history $hostDir $native
python -B -X utf8 "$src/cross_check.py" $surface "$p/cuffhost/verify-23a40170e8"
```

六项合成测试覆盖靠近面、共面、换侧符号、分材质限制、轴角和腕姿保护。早期 `residual-oga23whg` 仍保留杯肩相对角二阶差峰值增加，未用于接线。
