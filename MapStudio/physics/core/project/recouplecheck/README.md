# 原山道与重新求解后的接触核验

本轮检查回答两个问题。箱子受力时，参与推箱的鞋面或小腿离力点有多远？演员或鞋底是否同时进入箱体、地面或另一条腿？

**摆速调整消除了受力部位在子步两端都离箱的记录，但右鞋仍有 9.119 毫米穿箱。所有方案保留为对照。** 原动作和反馈版都还有双大腿网格交线。更换横移方向以后，箱子方向与位移明显改变，不能将一条走位的验收结论套到另一条走位。

## 五份正式工程

取证源为 grade/recouple/run-i7vPAD 的四份原生工作台导出和 grade/recouple/swing-gpfhTl 的追加摆速版。所有 .take.json 均独立重新求解，并逐帧核对以同名 .json 提交的骨点、箱体和接触。每份 124 帧，24 帧每秒，192 Hz 刚体。首帧记为 F0。F71.875 表示 F71 至 F72 的第七个子步。每份总计 985 个采样时刻。

| 版本 | 箱心水平位移 | 作品帧最深穿箱 | 含子步最深穿箱 | 同部位分离次数 / 受力代理子步 | 受力点加权距离 |
| --- | ---: | --- | --- | ---: | ---: |
| 原片 original | 607.392 | 133.674 F78 | 134.195 F82.25 右大腿 | 11 / 168 | 82.221 |
| 正向试走 forward | 563.235 | 11.493 F71 | 13.095 F71.75 右鞋 | 0 / 27 | 6.863 |
| 反向试走 reverse | 1137.978 | 127.097 F73 | 128.080 F73.375 右小腿 | 24 / 236 | 65.606 |
| 响应修正 response | 448.936 | 7.220 F72 | 7.448 F71.875 右鞋 | 1 / 26 | 3.729 |
| 摆速修正 swing | 399.405 | 8.166 F72 | 9.119 F71.75 右鞋 | 0 / 26 | 4.320 |

表中长度均为毫米。每个有法向冲量的接触点，用箱面局部坐标分别计算子步前后同一点到同侧腿三角面的最近距离。两端取较小值，再按各点冲量加权。测量保留初末两值及各自最近的面号。此指标反映接触位置，不能单独说明是否推得自然。穿箱按整张演员网格的有符号间隙另算。

**对应部位与同侧腿要分开看。** response 的 F71.375 右脚受力点冲量 1.786 N·s。鞋到箱面的最小间隙从 +7.964 变到 +0.125 毫米。右小腿已入箱 4.053 毫米，若只看整条右腿，这次鞋面分离就会漏掉。swing 把摆速参数从 0.45 调到 0.37 米每秒，重算后该时刻右脚受力点峰值 1.914 N·s，右鞋到箱面最小间隙从 +6.255 变为 −1.448 毫米，受力点到右鞋表面末距 0.013 毫米。它还留下了其他位置的穿入，箱子水平位移比 response 少了约 50 毫米。

## 鞋底和两条腿

| 版本 | 左鞋最低间隙 | 右鞋最低间隙 | 承重最大水平漂移 | 双膝最小距离 |
| --- | ---: | ---: | ---: | ---: |
| original | −1.062 | −3.270 | 0.181 | 94.462 |
| forward | +0.172 | +0.142 | 0.194 | 156.273 |
| reverse | +0.121 | +0.136 | 0.170 | 148.386 |
| response | +0.172 | +0.142 | 0.194 | 155.701 |
| swing | +0.172 | +0.142 | 0.194 | 155.733 |

两块地面使用工作台工程中实际渲染网格和世界变换。沿世界 Y 找同一 XZ 的最高覆盖面，包括鞋底边跨过地面折线的情况。承重漂移跟随首帧最低间隙起 0.5 毫米内的同一批点，统计承重窗内最大单点水平位移。response 和 swing 的承重最大离地 0.868 毫米。其余位置未套用单一地面平面。

原片检出双鞋、双小腿、异侧小腿和鞋相交。四种改动均未检出这些组合的交线。仍有双大腿交线，985 个时刻中原片为 917 次，forward 为 207 次，reverse 为 317 次，response 和 swing 各 209 次。这里按相交时刻计，交线长度不能代表穿入深度。完全包含而不穿过另一层表面的情况无法用交线检出。

## 复现

从 MapStudio/physics 使用现有 Python、NumPy、Node、Rapier 0.21.0 和 three。$core 指向取证根目录中的 core。所有写入在指定输出目录，程序创建唯一子目录，依次单线程计算。不启动 Unity 或服务。复用同级 feedbackcheck、boxcheck、solecheck 的蒙皮和几何代码。

~~~powershell
$tool = 'core/project/recouplecheck'
$scene = "$core/grade/recouple/run-i7vPAD"
$swing = "$core/grade/recouple/swing-gpfhTl"
$out = "$core/project/recouplecheck"
python -B "$tool/test_review.py"
python -B "$tool/batch.py" $scene $out
python -B "$tool/review.py" "$swing/swing.take.json" $out --proof "$swing/swing.json"
node --v8-pool-size=1 "$tool/reject.mjs" "$swing/swing.take.json" "$swing/swing.json" $out
~~~

batch.py 读取目录内 report.json 的 results 对象，按名称匹配独立的 .take.json 与 .json。review.py 可单独验证一个工程。--proof 要求原作摘要、演员、箱子、时基、骨点和箱体变换一致，若携带 contacts 则需与重新求解的接触记录相同。--quick 仅用于初筛，保留整帧、实际受力子步及其起点，跳过地面与腿部自交。compare.py 拒绝以快速结果做完整核验。

六项解析测试覆盖面内和边缘投影、旋转箱面、同一子步多个受力点、间断冲量及不完整结果。第一批 g0 输入的四个错误样本在 refused-vKtS2w，分别改原作摘要、箱体位置、骨点或接触，均被拒绝。可把下列路径改成新一次命令打印的目录复测。

~~~powershell
$run = "$out/compare-oeygyki5"
python -B "$tool/compare.py" "$run/audit-02l2vh14" "$run/audit-az02d_do" "$run/audit-gqjkmrkq" "$run/audit-eunzed6e" "$out/audit-ykcdk3gx"
~~~

## 证据与口径

- 输出根目录的 results.json 是五版共同格式的对照。compare-oeygyki5/index.json 给出首批四版的文件夹和各部位分离时段。原片、正向、反向、响应分别为 audit-02l2vh14、audit-az02d_do、audit-gqjkmrkq、audit-eunzed6e。摆速修正在输出根目录的 audit-ykcdk3gx。
- 每个审核目录包含 summary.json、rows.json、events.json。rows 记录全部时刻和部位的有符号间隙，events 记录每个实际受力点的法向冲量、箱面局部坐标、采样前后的世界坐标、受力骨段及同侧最近面。XYZ 单位米，MM 后缀单位毫米，冲量单位 N·s。负间隙表示进入。
- 首批四份记录完成后补充了 directSeparatedSteps 与 directSeparations，重新读取原 events.json 的严格结果在 strict-initial.json。旧摘要保留原样。新版直接在 impulses 下写入这两个字段。separatedSteps 仍统计整条同侧腿。多点按同部位同一子步去重。
- 另有旧 distance 对照 audit-tuhbjdys、首轮 b2 对照 audit-dwzlu1s7、地面修正 g0 对照 audit-q1i9nll2。b2 的 F42.5 右鞋穿地 1.840 毫米，g0 在同一位置转为离地 0.598 毫米。正式 forward 已从自己的原工程另算。

probe.mjs 在独立进程用 SDK 刚体工厂观察 Rapier 每次步进后的接触流形，按 flipped 判断箱面一侧，读取每个有冲量的局部点，核对箱面残差和公开帧合计。接触点筛选阈值为 0.0000001 N·s。受力点距离在子步前后分别量，若两个时刻对应部位均与箱子有正间隙则标出，区间内可能仍有瞬时接触。单个代理施力不能据此算成可见鞋已施力。

箱体位置和转角取真实刚体子步。演员来自现有导出器的 GLB 绑定、局部平移和四元数插值，未新增播放器回采。上一轮对两份已采片的逐点校准见 feedbackcheck。此处只覆盖单骨绑定排练网格、静态地表和独立刚性长方体。离散样本不能保证两个子步之间的连续净空，也没有评定镜头表演质量。
