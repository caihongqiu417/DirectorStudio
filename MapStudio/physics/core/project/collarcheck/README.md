# 交接退手的肩带跟随复核

本工具只读两份交接工程和播放器存档。每次运行都会新建结果目录，所有检查通过后才写 `summary.json`。单独的 `*.collar.json` 可能只是中途诊断数据。

## 两件原生回放的结果

两件作品均为 24 帧每秒，各验证 F0–51 共 52 帧。EX2 已含转肘和手臂轴向旋转，EX3 在这套动作上加入肩带跟随。F24 的交接和所有计划外帧的已采骨骼与掌垫均零差。接方全身、递出方其余骨骼、另三手状态、道具位姿与交接归属逐帧相同。

| 实测项目 | 罗盘 | 杯 |
| --- | --- | --- |
| 计划改动段 | F28–31 | F28–34 |
| 肩带转角、肩点和肘点最大变化 | 0.81250°、2.439、16.728 毫米 | 1.00000°、3.002、14.611 毫米 |
| 肩相对肩带的单帧转角峰值 | 18.048° → 15.514° | 11.796° → 9.622° |
| 前臂相对上臂的单帧转角峰值 | F31，31.605° → 24.040° | F32，29.879° → 24.031° |
| 前臂相对上臂的角速峰值 | 758.532 → 576.970°/秒 | 717.089 → 576.747°/秒 |
| 肘弯角单帧变化峰值 | 31.490° → 23.787° | 28.095° → 20.232° |
| 腕相对前臂的单帧转角峰值 | 12.327° → 12.327° | 18.994° → 17.492° |
| 腕点与腕世界旋转最大差 | 0.000300 毫米、0.0000263° | 0.000267 毫米、0.0000234° |
| 掌垫点最大差 | 0.000292 毫米 | 0.000268 毫米 |
| 肘转最快帧的腕弯 | F31，66.331° → 62.835° | F32，49.956° → 47.485° |
| 腕弯增加段和最大增量 | F28–30，F30 加 0.3314° | F28–31，F31 加 0.2899° |
| 整段最大腕弯保持原值 | F22，76.376° | F19，65.105° |

两件各有一帧仍超过 576°/秒的试算目标。部分转动移到下一帧，罗盘 F32 的相对肘转从 8.884° 增至 14.488°，杯 F33 从 14.383° 增至 19.718°。杯的肘点二阶差峰值从 F31 的 40.154 变为 F33 的 40.311 毫米/帧²。复看时应包含这些帧，尤其留意杯的收势。

逐骨对照计划后，所有世界位置误差小于 0.000401 毫米，世界旋转误差小于 0.000049°，三段骨长相对 EX2 的误差小于 0.000199 毫米。此轮检验确认了肩带试算的实现精度。交接前的最大腕弯仍保留。

[双件校验收据](~/Documents/ZaojingReview/CinePhysics-1213/core/project/collarcheck/native-6ediioc3/summary.json) · [罗盘逐帧数据](~/Documents/ZaojingReview/CinePhysics-1213/core/project/collarcheck/native-6ediioc3/0.collar.json) · [杯逐帧数据](~/Documents/ZaojingReview/CinePhysics-1213/core/project/collarcheck/native-6ediioc3/1.collar.json)

## 如何重算

从仓库根目录运行 PowerShell。使用本机已有的 Python 3.14.2、NumPy 2.4.4、SciPy 1.18.1，复用相邻 `armplane` 的存档读取和散列校验。无需启动播放器。

```powershell
$src = 'MapStudio/physics/core/project/collarcheck'
$p = '~/Documents/ZaojingReview/CinePhysics-1213/core/project'
$area = "$p/collarcheck"
[void][System.IO.Directory]::CreateDirectory($area)
$env:TEMP = $env:TMP = $env:MAP_DIST = $area
$env:OMP_NUM_THREADS = $env:OPENBLAS_NUM_THREADS = '1'
$env:CUDA_VISIBLE_DEVICES = '-1'
$ex2 = "$p/swivel/host-gm4mfemp"
$plan = "$p/clavicle/plan-eccnJC"
$ex3 = "$p/clavicle/host-3ger8pzi"
python -B -X utf8 "$src/test_collar.py" -v
python -B -X utf8 "$src/inspect_collar.py" $ex2 $plan
python -B -X utf8 "$src/inspect_collar.py" $ex2 $plan $ex3
```

六项单元测试均已通过。前一个复核命令输出 `dry-*`，以 EX2 实采为基准，按计划独立计算 52 帧的世界姿势。未采集的预测值标有 `mode=plan-only`。最后一个命令输出 `native-*`，读两轮实际存档，结果标为 `mode=native`。数据 0 对应罗盘，1 对应杯。对同一批存档独立重算的 `native-7rtc1pna` 与 `native-6ediioc3` 中三份文件的 SHA-256 逐一相同。

## 复核方式

- EX2 和 EX3 的工程、世界姿态、四手状态、手指绑定及网格各自核对 SHA-256。校验轨道自身的散列，并从 EX2 逐键重建 EX3，对照实际轨道以及移除该轨道后的工程文档。
- SDK 的右手系世界坐标转为 Unity 世界坐标，点按 `[-x,y,z]`，四元数按 `[x,-y,-z,w]`，分量顺序均为 xyzw。读入位置使用米，输出差值用毫米。
- 每帧按演员和骨名匹配，核对绑定来源、正序帧号及存档内的逆序复核计数。两名演员共 99 个已导出关节，按递出手臂、该手 15 指骨、递出方其余 29 骨和接方 51 骨分组。肩带根对应 Shoulder，上臂起点对应 UpperArm，肘对应 Forearm，腕对应 Hand。
- `data` 为逐帧数组，`peaks` 为全段绝对值峰值及帧号，`joints` 为逐骨峰值。`change` 对照 EX2，`error` 对照计划，三段骨长误差直接对照 EX2。腕点、腕朝向、掌垫、非目标骨及计划外帧的位置和角度容差各为 0.002 毫米和 0.002°。道具位姿、归属、接触状态和另外三手的状态字段逐值比较。
- `bend` 取肘到腕与腕到中指根夹角。`fold` 取肩到肘与肘到腕夹角。`elbowRelativeStep` 取前臂相对上臂的四元数逐帧转角。`wristRelativeStep` 对应手相对前臂。转角记在结束帧，`speed` 乘作品帧率得到平均角速。位置二阶差记在三帧的中间帧。
- `tradeoffs` 标出局部增加及超出目标角速的帧。角速目标属于试算代价，复核通过只说明实际骨架与计划吻合。整帧数据无法给出子帧峰速。此处检查网格文件绑定，手套穿插、手腕接缝和衣袖外形需要另行核对实际三角面与画面。
