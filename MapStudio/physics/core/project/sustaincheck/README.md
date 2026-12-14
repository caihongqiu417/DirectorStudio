# 山道推箱的持续受力复核

同一个箱子在坡上自己也会移动。核验时重算同一份工程两遍，一遍保留碰撞，一遍只把指定演员和这个箱子的碰撞关闭。保留两者与地形、其余物体的碰撞，演员骨点、手排事件、帧率和重力均相同。检查受力前两次箱心差小于 0.01 毫米，再量最终箱心的水平差、受力代理沿冲量方向被挡回的距离，以及屏幕上实际可见的腿面。

## 重跑

从 MapStudio/physics 调用现有 Node、Rapier 0.21.0、three、Python 3 和 NumPy。下文 $core 为本机取证根目录中的 core。按顺序运行，每个工程创建独立目录，既有证据不覆盖。无需启动引擎、网络服务或图形设备。

~~~powershell
$tool = 'core/project/sustaincheck'
$out = "$core/project/sustaincheck"
$ref = "$core/grade/recouple/run-i7vPAD"
$src = "$core/grade/sustain"
$final = "$src/run-0gBjVw"
New-Item -ItemType Directory -Force "$out/tmp" | Out-Null
$env:TEMP = $env:TMP = "$out/tmp"
$env:UV_THREADPOOL_SIZE = '1'
python -B "$tool/test_sustain.py"
python -B "$tool/sample.py" "$ref/original.take.json" "$out"
python -B "$tool/sample.py" "$ref/forward.take.json" "$out"
python -B "$tool/sample.py" "$ref/reverse.take.json" "$out"
python -B "$tool/sample.py" "$src/sweep0.take.json" "$out" --baseline "$ref/forward.take.json"
python -B "$tool/sample.py" "$src/tail0.take.json" "$out" --baseline "$ref/forward.take.json"
python -B "$tool/sample.py" "$final/forward.take.json" "$out" --baseline "$ref/forward.take.json"
$swap = node --v8-pool-size=1 "$tool/swap.mjs" "$ref/reverse.take.json" "$src/tail0.take.json" "$out"
python -B "$tool/sample.py" "$swap/swap.take.json" "$out" --baseline "$ref/reverse.take.json"
python -B "$tool/sample.py" "$final/reverse.take.json" "$out" --baseline "$ref/reverse.take.json"
$cases = (Get-ChildItem "$out/audit-*" -Directory).FullName
python -B "$tool/catalog.py" @cases
~~~

每个工程读取同名 .json 表演轨，也可以用 --proof 指定。用 SDK 导出的紧凑 JSON 以保持摘要相同。--baseline 指向相同走位、相同系统配置的未变速工程。带有 metadata.sustain.phase 时，允许延长镜头，时间映射须从原 F0 连续递增至原最后一帧。catalog.py 复核整段离线数据、各受力窗口和开关碰撞的对照，可加 --json 输出机器可读数据。

## 计量方法

1. 每份工程独立调用 recouplecheck/probe.mjs 和 review.py，校对原始 SHA、每帧骨点、箱子轨迹及接触。按 GLB 的局部平移与四元数插值重建排练演员所有三角面，检查实际旋转箱子、左右鞋和地面、左右腿之间的交线。受力点从 Rapier 流形的箱面局部坐标取出，在子步前后分别求世界坐标到施力**同一骨段**三角面的最近距离。
2. control.mjs 对同一工程做开关碰撞的对照。开启时另核对每个子步的箱心和各部位冲量。关闭时逐次确认没有对应冲量。代理受阻距离取关闭比开启多走的位移在箱子所受法向冲量方向上的投影，按冲量加权。此量描述物理代理，演员骨架上的速度变化另按原工程和重定时工程的世界骨点计算。
3. 作品每秒 24 帧，刚体每秒 192 步。F77.875 是 F77 到 F78 的第七个子步终点。相邻区间按完整子步计时，任意缺步都会断开。每个接触点的法向冲量超过 0.0000001 N·s 即入表。同一时刻多点先求和。以每步平均力达到箱重的 10% 筛掉零星小冲量，9.8 千克箱子约为 0.0501 N·s。另给 5% 和 20% 对照。effectiveMS 是冲量总和平方除以各步冲量平方和再换算成毫秒，用于识别尖峰集中，不代表实际连续时长。
4. 受力时同一骨段两端间隙都为正则记离箱。near 只合计至少一端该部位到箱且同端受力点离该部位不超过 5 毫米的冲量。bounded 再排除任一端全身穿入超过 10 毫米的步。backed 还要求两端双鞋都不穿地且有一只鞋在承重窗内，承重间隙和漂移均不超过 1 毫米。
5. strict.json 的联合检查更严。要求每一受力点均满足上述同端到箱条件，冲量合计达标，支撑有效，子步两端没有左右腿交线。分别统计全身最多穿入 0、1、3、5、10 毫米的连续区间。表中 5 毫米只是比较用的容差。所有负间隙仍计作穿入，任一局部时窗达标都不代表整段通过。

## 首批结果

前七行均为 124 帧，含子步 985 个时刻。证据目录位于 $out。受力栏取 10% 箱重门槛的最长连续毫秒数。离箱按同部位子步去重。联合栏采用上述 5 毫米容差。间隙和箱心差单位毫米。

| 来源 | 证据目录 | 受力 | 联合 | 离箱 | 最深间隙 | 两种碰撞设置的末帧箱心差 |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 原片 original | audit-nrt93s7q | 677.1 | 0 | 11 | −134.195 | 619.023 |
| 同向走位 forward | audit-72fpw999 | 104.2 | 5.2 | 0 | −13.095 | 564.332 |
| 反向换位 reverse | audit-t90wjc22 | 630.2 | 0 | 24 | −128.080 | 1141.188 |
| trial0 | audit-3xnx3f6b | 380.2 | 317.7 | 0 | −7.828 | 209.556 |
| hold0 | audit-w9bsggtr | 333.3 | 229.2 | 9 | −12.090 | 215.918 |
| damp0 | audit-roduj52y | 651.0 | 302.1 | 6 | −6.213 | 222.143 |
| sweep0 | audit-35esxcin | 807.3 | 593.8 | 10 | −4.919 | 228.117 |
| 延长至 143 帧 tail0 | audit-zwpcjx8c | 807.3 | 593.8 | 10 | −4.919 | 228.285 |
| 143 帧加上身跟随 lean0 | audit-ie5zrov0 | 807.3 | 593.8 | 10 | −4.919 | 228.285 |
| 143 帧换位 swap | audit-8taz6tes | 1083.3 | 0 | 6 | −126.102 | 1163.675 |
| 143 帧换位加上身跟随 | audit-n3rddwkg | 1083.3 | 0 | 6 | −126.102 | 1163.675 |

原片受力持续超过半秒，但演员穿过箱面，双脚也分别进入地面 1.062 和 3.270 毫米。hold0 每个作品帧看似连续，实际有 4 步和 7 步没有冲量。sweep0 共 22 加 155 个受力子步，联合检查 F77.875 至 F92.0 连续 114 步，593.75 毫秒。容差收紧到 3 毫米剩 406.25 毫秒，1 毫米下没有符合的步。F75.875 至 F77 右小腿 10 步在受力前后都离箱。F81.5 右鞋进入箱面 4.919 毫米。右鞋最大支撑间隙为 F100 的 1.159 毫米，最大漂移为 0.220 毫米。双大腿在 245 个时刻有交线。

sweep0 关闭碰撞后的箱心仍沿 X、Z 移动 32.592、15.062 毫米。开启后右鞋、右小腿代理沿受力方向分别平均被挡回 2.281、2.250 毫米。对齐最长受力段所用的同一段源动作，骨盆水平速度由 0.850 降为 0.148 米每秒，右踝由 3.138 降为 0.547 米每秒。该减速已写在候选动作里，关掉障碍仍会按该节奏播放。若保持原总长，收势最高要赶到 1.867 倍速。

## 延长收势与反向换位

tail0 比原工程增加 19 帧，按原时段对齐后保持同一段受力。最高速率降为 1.00171 倍。左右鞋最小离地 0.179 和 0.183 毫米，最大支撑间隙和滑移降为 0.868 和 0.194 毫米。仍有 10 个右小腿受力子步双端离箱和 255 个时刻双大腿相交。

lean0 对照 tail0 的箱体、接触、骨盆和两腿逐帧相同。按两版骨盆至头部的向量实量，上身从 F71 开始变化，F85 达 3.535°，F110 后回到 0.001° 内。F85 头部最大移动 30.684 毫米，胸部 13.807 毫米，左手和右手分别在 F87、F86 达到各自的最大偏移。上身变化没有消除右鞋穿箱或小腿分离。两组摘要一致性与全部骨点差保存在 $out/lean0.json。

~~~powershell
python -B "$tool/torso.py" "$src/tail0.take.json" "$out/audit-zwpcjx8c" "$src/lean0.take.json" "$out/audit-ie5zrov0"
~~~

独立换位的可编辑工程在 $out/swap-wnd5RV/swap.take.json。swap.mjs 把 tail0 的完整源时刻序列移到相反走位 reverse，重新贴地并计算新箱轨。match.json 包含两个输入、时刻序列、工程和表演的摘要。尽管冲量超过一秒，右小腿在 F88.875 进入箱子 126.102 毫米，联合检查没有合格子步。左右鞋均未穿地，最大承重离地和漂移为 0.979 和 0.166 毫米，双大腿有 404 个时刻相交。每条 143 帧版本含首帧共 1137 个采样时刻。

## 正式两份工程

grade/sustain/run-0gBjVw 的 forward 与 lean0 的工程和表演摘要分别相同。reverse 的上身驱动输入摘要与独立换位生成的 swap.take.json 相同。反向从 F68 开始改变上身，F85 达到 3.743°，头部最大位移 32.493 毫米，胸口 14.622 毫米，F111 后回到 0.001° 内。开启上身跟随前后，反向箱体、接触、骨盆及两腿逐帧一致。最长受力仍超过一秒，联合检查仍为零。

两作提交的 hits 日志分别有 177 和 211 个受力子步，逐项核对帧、子步时间、受力部位和冲量均一致。结果在 $out/forward.json 和 $out/reverse.json。下列命令核对此次留存的测量。若重新采样，请代入新输出的审核目录。

~~~powershell
python -B "$tool/torso.py" "$src/tail0.take.json" "$out/audit-zwpcjx8c" "$final/forward.take.json" "$out/audit-ie5zrov0" --trace
python -B "$tool/torso.py" "$out/swap-wnd5RV/swap.take.json" "$out/audit-8taz6tes" "$final/reverse.take.json" "$out/audit-n3rddwkg" --trace
~~~

## 证据与边界

- summary.json 与 detail.json 沿用 recouplecheck 的工程、表演、全身、鞋底和交线摘要。rows.json.gz 为逐子步三角面、骨段间隙和地面，events.json.gz 为原始箱面受力点和最近面证据，control.json.gz 为开关碰撞的轨迹。
- cells.json 按时刻和部位合并力点，保留冲量、两端间隙、力点误差、代理受阻距离及两腿交线。sustain.json 含窗口、箱心差和同时段骨点速度。timing.json 对齐源动作的相位，测量路径速度、延时和收势速率。strict.json 列联合检查的各档时窗。必要时可用 Python 的 gzip.open 读取压缩 JSON。
- 使用单骨绑定排练网格、可见静态地面和单个长方体动态箱子。没有新增 Unity 采样或成片复拍。每秒 192 次的离散检查仍可能漏掉子步内部的瞬时擦过，双腿交线不能换算成穿入深度。演员可见的速度用作品帧骨点折线算，表面间隙另按完整 GLB 关节变换算。代理受阻不能证明动画会在移开箱子后自动恢复原节奏。
