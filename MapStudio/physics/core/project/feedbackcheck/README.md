# 反馈后能不能看见演员推箱

**当前三个保留原箱轨迹的反馈版本都不宜确认为推箱镜头。** 锁脚版仍穿箱。换落点后穿入减小，却有不少冲量找不到对应的腿部接触。极宽步版虽然避开了箱子，但所有加载子步的两端都看得到同侧腿与箱子的间隙。建议重新协调走位、落脚、膝盖、手部与箱子运动，保留原片对照。

## 同轨实测

山道原片及三个反馈版本均为 124 帧，24 帧每秒。刚体每秒 192 步。F0 表示首个作品帧，F74.625 表示 F74 到 F75 之间第 5 个求解子步。每版共 124 个作品帧和 861 个帧间采样。脚掌进水、衣物遮挡或视觉效果不参与下列三角面间隙测量。

| 版本 | 穿箱作品帧 | 最深作品帧 | 985 次采样最小间隙 | 有冲量且同侧腿两端均分离 | 证据子目录 |
| --- | ---: | --- | --- | ---: | --- |
| 原片 | 16 | F78 右大腿 −133.674 | F82.25 右大腿 −134.195 | 0 / 168 | check-5y9607gp |
| 脚印固定 frames | 13 | F83 右小腿 −89.836 | F83.125 右小腿 −90.346 | 51 / 168 | check-qe8fgse8 |
| 换落点 replant | 5 | F74 右小腿 −14.441 | F74.25 右小腿 −16.379 | 125 / 168 | check-u5knn563 |
| 极宽步 wide | 0 | F80 最近 +7.582 | F74.625 右小腿 +2.926 | 168 / 168 | check-iw68bv5z |

间隙以毫米计，负号表示网格进入箱体。加载记录按代理和子步计，同步触碰的左右小腿分开统计。四份记录的触箱代理、时刻和法向冲量逐项相同，法向冲量标量合计 208.946 N·s。脚印固定版本把 F81 右手穿入增加到 41.394 毫米。换落点版承重脚印相对原作最大改动 276.397 毫米，脚底低点在新承重窗内的最大水平漂移小于 0.001 毫米。极宽步版 F83.5 左小腿仍记录 0.183 N·s 冲量，子步前后左腿最近点却距箱 209.946 和 219.665 毫米。

每次随反馈输入保存一份 input.json。三个输入的逐帧数组均已逐项比对 grade/feedback/chain/chain-5zBzld 下的对应正式版本，帧数组相同，帧外说明字段可能有差异。输出根目录下 summary.json 由 compare.py 生成。

## 原片的受力偏差

每一项都对应同帧实采演员、原始动捕目标和 SDK 受力体。代理误差是目标到代理的位移。代理间隙取所有实际碰撞形状离箱子的最小值。

| 时刻和可见部位 | 可见面入箱 | 对应的受力代理 | 代理到箱面间隙 | 同帧位置差 |
| --- | ---: | --- | ---: | --- |
| F78 右大腿膝端 | 133.674 | 没有大腿代理，参考右小腿 | −0.011 | 可见最深点超出小腿代理表面 136.238 |
| F78 右小腿 | 127.256 | 右小腿胶囊 | −0.011 | 中心相差 248.659，膝端相差 194.290，踝侧端点相差 302.489 |
| F82 左小腿 | 47.001 | 左小腿胶囊 | +0.040 | 中心相差 35.520，膝端相差 65.141 |
| F77 右手 | 24.651 | 腕部球 | +32.006 | 腕点相差 0.045，最深点离球心 99.686，球半径只有 35 |

小腿碰撞体受箱体阻拦，原动作的膝踝却继续前移。受力体与可见演员的差距在 F79 达到右小腿中心 254.049 毫米、膝端 222.336 毫米。右手则是覆盖不足。腕球可以紧跟腕点，却没有覆盖排练演员前臂以外的掌端，F77 右手对箱冲量为零。应在同一帧检查大腿末端、小腿和掌端，不能单靠胫骨胶囊或腕球批准镜头。

## 其他路线与跨脚

旧版原位、侧移和重新推箱方案各自重跑自己的求解轨迹。它们可比较动作与接触，不适用固定轨迹校验。

| 方案 | 作品帧最小间隙 | 子步最小间隙 | 子目录 |
| --- | --- | --- | --- |
| 侧移 8 厘米 | F69 右大腿 −2.392 | F69.25 右大腿 −2.549 | check-7e9nvz6u |
| push/distance | F71 右小腿 −8.268 | F71.5 右鞋 −11.293 | check-0ddnpha4 |
| push/clearance | F71 右小腿 −4.323 | F70.625 右小腿 −6.648 | check-2tu0j_f5 |

clearance 的右鞋在作品帧离箱最近还有 5.842 毫米，F71.5 已经进入 6.291 毫米。左右腿互相遮掩时另外运行 legs.py。原片双鞋在 F71 和 F103 已有交线，排练大腿靠髋处也常交叠，单看交线总数会掩盖新增问题。

- 原片 legs-myzxsryq。固定脚印 legs-ziacarpo，新增左右大腿与异侧小腿相交，集中在 F67–70 和 F84–86。
- 换落点 legs-13usiv5c，双小腿新增 F68.5–69.5，双鞋新增 F71.75–71.875。
- 宽步 legs-w5fvrdo9，双小腿新增 F68.125–69.5、F71.875 和 F84–85。双鞋新增 F70.875 和 F71.75–72.75。
- 原片、换落点和宽步分别在 arms-r8hz0tw9、arms-5z9baesx、arms-jj7uyte1，采样时刻手臂与腿没有检出交线。交线的长度不能用作穿透深度，也无法排除一个封闭网格完全包含另一个网格的情况。

## 复现

工作目录为 MapStudio/physics，$core 指向本机取证根目录下的 core。依赖当前项目已有的 Node、Rapier 0.21.0、three、Python 和 NumPy。命令不启动 Unity。每次在所选输出目录创建独立子目录，控制台打印实际路径。

~~~powershell
$env:OPENBLAS_NUM_THREADS='1'
$tool = 'core/project/feedbackcheck'
$out = "$core/project/feedbackcheck"
$raw = "$core/grade/portguard/run-89PjCr/original.take.json"
$scene = "$core/project/terrain/play-2552dxtt"
$chain = "$core/grade/feedback/chain/chain-5zBzld"
python -B "$tool/test_feedback.py"
python -B "$tool/audit_feedback.py" $raw $out --terrain "$scene/4-before" --calibrate
foreach ($id in 'frames','replant','wide') {
  python -B "$tool/audit_feedback.py" $raw $out --terrain "$scene/4-before" --feedback "$chain/$id.json"
}
python -B "$tool/legs.py" $raw $out --feedback "$chain/replant.json"
python -B "$tool/legs.py" $raw $out --feedback "$chain/replant.json" --arms
python -B "$tool/audit_feedback.py" "$core/grade/guard-ui28/approved.take.json" $out --terrain "$scene/4-after" --calibrate
foreach ($id in 'distance','clearance') {
  python -B "$tool/audit_feedback.py" "$core/grade/push/run-3X63Fl/$id.take.json" $out --terrain "$scene/4-before"
}
~~~

对同一原片的结果做交叉校验时，将下列四个路径替换成实际输出。首个必须是原片结果。

~~~powershell
python -B "$tool/compare.py" "$out/check-5y9607gp" "$out/check-qe8fgse8" "$out/check-u5knn563" "$out/check-iw68bv5z"
~~~

## 可复用输入和证据

- audit_feedback.py 接收编辑器导出 .take.json。可选 --feedback 接收带 source 原作 SHA-256、id、boxId、fps 和 frames 的 JSON。每帧带 tick、joints、box，箱子含 position、rotation 和 size。坐标为 SDK 右手米制，Y 向上，四元数按 XYZW。只使用候选骨点替换可见动作，按原作重算箱体、受力代理和冲量。候选的箱轨与原作逐帧校验，位置容差 0.01 毫米，四元数分量向量差容差 0.00001，允许正负同姿。输入中的腿部诊断和冲量字段不作为测量依据。
- --terrain 使用播放器保存的 .bin 与 .json 同名前缀，按原作指定的静态地形与山道测承重鞋底。--calibrate 仅对同一动作使用，逐顶点校验全身和箱体。两份旧实拍与离线重建相比，演员 124 帧每帧 3718 个顶点的最大误差 0.002382 毫米，箱体最大 0.001051 毫米。新反馈没有另开播放器，数值来自同一导出器生成的 GLB 蒙皮重建。
- sample.mjs 在独立 Node 进程对 SDK 工厂注入只读的步后观察，通过公开结果核对子步的末姿和冲量之和。skin.py 读取 GLB 绑定矩阵、权重及局部动画采样。作品帧间对局部位移作线性插值、旋转作最短弧球面插值，用同一时刻真实求解的箱体位置和旋转量全身三角面。F0 没有前一帧，仅使用该帧解算终点。985 个离散时刻无法证明更短时间内从未擦过。
- report.json 汇总，frames.json 保留逐作品帧骨段、代理和近箱实际面，intermediate.json 保留其余子步，loaded.json 按受力代理列出冲量和子步始末的同侧大腿、小腿、鞋面最小间隙，feet.json 在提供地面时记录承重与漂移。仍可能发生子步内接触，正间隙用于标出复查位置。compare.py 输出风险，不代替导演确认。
- 采用同级 boxcheck 的三角面与箱体算法及 solecheck 的鞋底与地面算法。覆盖单骨绑定的排练角色、一个刚性长方体、静态地面和规则时基。同一镜头重算需保持碰撞体、物件、关节命名与单位约定一致。没有模拟插值姿势对道具的第二次施力。
- 四项独立单测覆盖四元数符号、胶囊距离、仅帧间穿入和异侧腿交线。negative-D8Xm9w/result.json 记录四项实际错误输入，错原作摘要、错帧号、位置和旋转各改单帧，均被拒绝。
