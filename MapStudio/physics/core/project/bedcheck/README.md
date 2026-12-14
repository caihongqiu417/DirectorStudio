# 箱子在可见坡面上的独立复核

脚尖前移 0.30 毫米的正向排练里，分块地面和修复内部边的三角地面都能保持 718.75 毫秒的局部接触。三角地面版后半段右大腿穿箱 22.126 毫米，分块版全程最深 2.853 毫米。直接保留原始内部边时，右鞋和小腿很快穿箱。现有结果支持保留分块版作正向局部对照，换位后仍需处理。没有一版能据此认定全程无穿插。

## 复核已有结果

在 MapStudio/physics 下运行。将 $core 指向本机审片资料的 core 目录。依赖现有 Node、Rapier 0.21.0、three、Python 3 和 NumPy。无需 Unity、网络和图形设备。

~~~powershell
$out = "$core/project/bedcheck"
$tool = 'core/project/bedcheck'
$old = 'core/project/sustaincheck'
New-Item -ItemType Directory -Force "$out/tmp" | Out-Null
$env:TEMP = $env:TMP = "$out/tmp"
$env:MAP_DIST = "$out/dist"
$env:UV_THREADPOOL_SIZE = '1'
$env:OPENBLAS_NUM_THREADS = $env:OMP_NUM_THREADS = '1'
python -B "$tool/test_bed.py"
python -B "$old/catalog.py" "$out/review-qa1f4ps0" "$out/review-ua5emoxv" "$out/audit-ausx737n"
$cases = (Get-ChildItem -LiteralPath $out -Directory | Where-Object { Test-Path (Join-Path $_.FullName 'strict.json') }).FullName
python -B "$old/catalog.py" @cases
~~~

单测覆盖只有投影边交点的坡面、上下重叠的地面和证据混用。catalog 复核已保存的几何和时段。重算源工程及地面合力请用下列命令。每次创建新目录，控制台首行显示实际路径。

~~~powershell
$bed = "$core/grade/bedmesh"
$trial = "$bed/run-ByBZC0"
$clear = "$core/grade/clearance"
foreach ($name in 'forward-fixed','forward-raw') {
  python -B "$tool/run.py" "$trial/$name.take.json" "$out"
}
node --v8-pool-size=1 "$tool/empty.mjs" "$trial/forward-fixed.take.json" "$out/review-qa1f4ps0" "$out"
node --v8-pool-size=1 "$tool/empty.mjs" "$trial/forward-raw.take.json" "$out/review-ua5emoxv" "$out"
foreach ($name in 'forward-fixed','forward-raw','reverse-fixed','forward-boxes') {
  python -B "$tool/run.py" "$bed/run-3X98p3/$name.take.json" "$out"
}
node --v8-pool-size=1 "$tool/empty.mjs" "$bed/run-3X98p3/forward-boxes.take.json" "$out/review-4mvx_n9a" "$out"
foreach ($name in 'run-wjWUWV/forward','run-8nZMiL/forward','run-8nZMiL/reverse') {
  python -B "$old/sample.py" "$clear/$name.take.json" "$out"
}
python -B "$tool/run.py" "$clear/run-8nZMiL/forward.take.json" "$out" --mode clearance --floor-only
~~~

empty.mjs 的第二个参数可换为该工程刚生成的完整 review 目录，脚本核对工程摘要。--floor-only 只做地面、箱体及控制轨迹复算。--mode clearance 核对同名 .contact.json 中有演员受力的子步。--mode actor 仅对照同名作品帧表演轨，缺少外部子步记录时须注明。默认模式读取同目录 report.json，重新计算工程和表演轨的 SHA-256，逐项对照 .steps.json、.hits.json 和清单列出的 .response.json。较早的 run-3X98p3 还没有外部合力记录，仅保留独立重算的合力。

## 同帧对照

所有片段均为 147 帧，每秒 24 帧，每帧重算 8 步。直接读取各自工程的骨点、刚体、材质、地面摘取网格和碰撞配置。三角网格的顶点和索引必须与可见地面逐项一致。复用 bedmesh 的后端及现有蒙皮测量函数，独立建立观察器并重算物理世界，未把其他工程的箱子轨迹或受力记录带入试算。以下结果仅针对这段排练和该后端。

| 输入 | 证据目录 | 最长受力 ms | 1 毫米联合 ms | 离箱步数 | 最深演员入箱 mm | 箱子入地 mm |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| clearance/run-wjWUWV 正向 | audit-i06p9enr | 1093.75 | 453.125 | 10 | 2.853 | 未另测 |
| clearance/run-8nZMiL 正向 | audit-ausx737n、floor-wnbjbx9c | 1093.75 | 718.75 | 11 | 2.853 | 0.917 |
| clearance/run-8nZMiL 反向 | audit-60djgvad | 578.125 | 5.208 | 183 | 114.857 | 未另测 |
| run-3X98p3 正向 boxes | review-4mvx_n9a | 947.917 | 0 | 10 | 4.919 | 0.730 |
| run-3X98p3 正向 fixed | review-9ufejzmg | 1104.167 | 0 | 111 | 22.823 | 2.260 |
| run-3X98p3 正向 raw | review-h5ym9l7k | 1067.708 | 10.417 | 0 | 5.132 | 1.643 |
| run-3X98p3 反向 fixed | review-ar2qjuf5 | 390.625 | 36.458 | 91 | 39.157 | 5.157 |
| run-ByBZC0 正向 fixed | review-qa1f4ps0 | 1057.292 | 718.75 | 100 | 22.126 | 2.172 |
| run-ByBZC0 正向 raw | review-ua5emoxv | 223.958 | 0 | 0 | 14.028 | 1.518 |

受力按每步演员与箱子总法向冲量换算，平均力至少达到箱重的 10%。离箱按受力部位和子步计，指同一骨段在子步两端与箱子均有正间隙。联合检查还要求所有受力点至少有一端在同一骨段触箱时距离该表面不超过 5 毫米，两端演员全身入箱不超过 1 毫米，双腿无交线、双鞋不穿地，且有承重鞋的离地和漂移都在 1 毫米以内。间隙来自排练 GLB 三角面，帧间按局部姿态插值。箱子入地另量可见地面与箱子三角面的最小垂直间隙，考虑投影内的角点和边交点。该量独立列出，不纳入上述演员联合门槛。负间隙表示穿入，表中取深度的正值。未重开 Unity，未测两次采样之间的连续极值。

run-ByBZC0 的 fixed 版在 F77.875 至 F95 连续 138 个子步终点满足联合检查。F97.375 右鞋已穿箱 5.473 毫米，F119.375 右大腿达到 22.126 毫米。对应 raw 版在 F76.125 右鞋和小腿分别穿入 14.028 和 9.927 毫米，联合限值放宽到 5 毫米仍无合格子步。两版承重鞋最大离地 0.868 毫米，最大漂移 0.194 毫米。修复内部边不能代替动作和轨迹的重新适配。

## 逐点读数与合力的区别

bed.json.gz 中每步保留地面接触点个数、求解点个数、能读到正冲量的锚点、指定地面对箱子的力事件及几何结果。bed.json 中 allRecords、visibleRecords 统计有该类读数的步数。箱子与三角地面的接触流形确有几何点，但在这里读到的 numSolverContacts 和逐点正冲量锚点数均为零。**不能据此判定地面没有施力，也不能把空的逐点法线列表解释成没有横力。** 分块地面可读到逐点冲量，旧版正向 boxes 有 7 步近水平法线，含 F81.125。

单独给箱子开启 CONTACT_FORCE_EVENTS，阈值为零。每步只取箱子与指定 bedId 碰撞体的事件，按箱子在配对中的顺序调整向量方向。totalForce 除以实际刚体频率得到这一步的合冲量向量，totalForceMagnitude 除以频率另存标量。事件没有逐个三角面的分配，几何最深面也不能据此认作施力面。

| run-ByBZC0 | 含 F0 之前 7 步的合力事件步数 | F0 至末帧的合力事件步数 | 箱子入地最深时刻及可见面号 |
| --- | ---: | ---: | --- |
| fixed | 1164 / 1176 | 1162 / 1169 | F81，247 |
| raw | 1169 / 1176 | 1167 / 1169 | F77.625，251 |

两份 .response.json 的时间、几何点数、求解点数、向量、标量均与重算值逐步一致。地面与箱子合力单列统计，演员持续受力仍使用演员与箱子的逐点法向冲量。

## 无演员对照

先只关闭目标演员与箱子这一对的碰撞，保留其他碰撞。再从刚体世界彻底移除 10 个演员代理，三次独立试验均与前一个控制组逐步箱心相同。位移取水平面两位置间的直线距离，前后两段数值不直接相加。

| 输入 | 证据目录 | 从 F0 到末帧 mm | 峰值 mm | 正常版首次受力前一步至末帧 mm |
| --- | --- | ---: | ---: | ---: |
| run-ByBZC0 fixed | empty-mdQa89 | 21.170 | 26.646 | 0.300 |
| run-ByBZC0 raw | empty-HxjyS0 | 20.846 | 26.793 | 0.328 |
| run-3X98p3 boxes | empty-xsd9lz | 35.950 | 41.847 | 0.177 |

空场位移峰值分别发生在 F4.375、F4.5、F5.125，大部分位移来自开头落稳。正常版首次演员受力分别在 F71.5、F71.625、F70.375。empty.json 中 afterXZMM 只描述从该时刻前一步开始的净位移，不能代替整段累计路程。
