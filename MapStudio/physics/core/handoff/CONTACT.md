# 交接时的道具局部避让

**推荐把两毫米方案作为可关掉的离线预览。四毫米版仅保留为反例。** 两种都保留刚体轨道和手部原始姿势。记录了修正后的道具位置、尚未避开的帧和所有位移量。没有改写任何镜头，不能直接确认整段表演可用。

- 两毫米方案的 [原速正反面](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/handoff/solve-is8bedda/contact-24fps.mp4)、[接触段半速](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/handoff/solve-is8bedda/contact-half.mp4)、[统计](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/handoff/solve-is8bedda/summary.json) 和 [逐帧修正示例](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/handoff/solve-is8bedda/0-correction.json)。
- 四毫米反例的 [同机位原速](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/handoff/solve-u3motyv_/contact-24fps.mp4)、[半速](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/handoff/solve-u3motyv_/contact-half.mp4) 和 [统计](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/handoff/solve-u3motyv_/summary.json)。

原速两段各 52 帧，合计 104 帧，每秒 24 帧，1280×720。手部来自同一份蒙皮记录，道具来自对应的工程三角面。两机位都跟随作者的原道具。三列从左到右是作者轨道、刚体接管和修正候选。画面仅展示两只表演手，检测包括四只手。

## 怎样复测

先按 [运行说明](README.md) 生成原始的完整 `run-*`，并做一次 `inspect_skin.py` 表面检查。也可以直接读本次存档。在仓库根目录的 PowerShell 运行下列命令。只用 CPU、NumPy、SciPy，视频另需 Pillow、微软雅黑与 FFmpeg。

```powershell
$base = "$HOME/Documents/ZaojingReview/CinePhysics-1213/core/handoff"
$env:TEMP = $env:TMP = "$base/tmp"
$env:MAP_DIST = $base
$env:CUDA_VISIBLE_DEVICES = "-1"
$run = "run-4rCokN"
$code = "MapStudio/physics/core/handoff"
python -B "$code/test_project_contact.py"
python -B "$code/solve_contact.py" $run
$solve = "solve-替换为本次输出的目录名"
python -B "$code/check_contact.py" $run $solve
python -B "$code/view_contact.py" $run $solve
```

每次求解都会新建独立目录，复算、审片只向新目录写入一次。要复现反例，用 `python -B "$code/solve_contact.py" $run '{"radiusMm":4}'` 另建一次求解，之后复算、审片。推荐参数为半径 2 毫米，轴向保护距离 0.035 毫米，时间系数 0.085 秒，128 个半球方向加三条坐标轴及反方向。以上是本次实验选值。两毫米设置重跑到 `solve-g2q61dzx`，两个样本所有帧的修正向量与首次运行逐项相同。小型对照覆盖换位、反射、共面、超出半径、无接触与时间平滑。

## 实测数据

这里的相交帧指任一只手表面和道具表面相交的作品帧。分离距离与位移单位均为毫米。

| 量 | 罗盘 | 青釉杯 |
|---|---|---|
| 原动作 / 刚体 / 两毫米方案相交帧数 | 23 / 18 / 2 | 6 / 5 / 2 |
| 刚体 / 两毫米方案的相交三角面对累计 | 451 / 205 | 240 / 134 |
| 刚体在原片以外增加的相交帧，修正前后 | 8 → 0 | 1 → 0 |
| 两毫米方案尚未解开的帧 | F19、20 | F20、21 |
| 位移峰值 | 1.871 | 1.743 |
| 相邻帧修正量之差峰值 | 0.432 | 0.335 |
| 修正量二阶差峰值，独立逐帧 / 平滑后 | 2.463 / 0.474 | 3.225 / 0.385 |
| 持有手掌垫至握点最大距离，刚体 / 平滑后 | 4.002 / 4.358 | 5.656 / 5.692 |
| 持有手表面至道具最大间隙，刚体 / 平滑后 | 0.700 / 0.901 | 1.542 / 1.415 |

四毫米版剩罗盘 F19，杯全部作品帧未检出手与道具相交。但仅 F19 到 F20 修正量就突变 2.617 / 3.407 毫米，二阶差峰值达 4.360 / 4.944 毫米，杯的持有手最大间隙也升到 1.857 毫米。扩大范围对表演连贯性和握持距离都不利。上述二阶差仅表示修正轨的离散变化，不能代替腕部实测或穿透深度。

### 罗盘

[逐帧记录](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/handoff/solve-is8bedda/0-audit.json) 中，F23、24、25 递出者手套与道具分别有 11、9、9 对相交，修正后这三帧均为零。F24 两手皮肤相距 13.208 毫米，掌垫到握点是 1.118 / 3.698 毫米，手套到道具最小间隙是 0.140 / 0.399 毫米。尚有 F19、F20 接收者手套与道具分别相交 179、26 对。F31 双手自身有 1001 对相交。档案中未匹配到该条的腕部与前臂旋转，保留四手掌面朝向变化作为代理读数。

### 青釉杯

[逐帧记录](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/handoff/solve-is8bedda/1-audit.json) 中，F19 接收者皮肤与杯的 22 对相交消失。F20、21 接收者手套与杯仍相交 81、53 对。F23、24、25 双手间隙为 0、1.820、2.159 毫米，F23 手指皮肤和对方皮肤仍相交 59 对。F24 掌垫到握点是 1.203 / 5.468 毫米，两手手套到道具间隙是 0.710 / 1.378 毫米。F30 双手自身仍有 313 对相交。

只匹配到接收者左手 F22–51 的腕肘记录。F23、24、25 腕部相邻世界转角为 7.43°、2.65°、0.12°，相对前臂为 8.76°、3.15°、0.08°。F30–31 世界转角达到 20.31°，相对前臂为 23.57°。F30 肘腕方向与腕到中指根皮肤质心的夹角约 55.67°。转腕仍需审片。修正没有改演员姿势，前后腕转相同。两条镜头 F31 递出者掌垫均已退出约 60–65 毫米，F51 分别退出 695 和 684 毫米，接收者持续持有。

## 怎样接入

读取 `N-correction.json` 的 `offsets[tick].offset` 三个分量，按世界坐标米叠加到同一镜头同一帧的原始刚体位置。旋转不变，握点和代理需随位置一起平移。关闭预览即去掉这一层。原始动态事件与归属沿用未改轨道，修正不回灌刚体世界。切换演员、动画、单位、场景变换、握点或刚体参数后需重新求解与复测。需要导入或导出时同时带上输入的 `report.json` 和候选 `solver.json` 以核对工程和采样来源。

1. [project_contact.py](project_contact.py) 用包围盒、包围球筛出可能接近的三角面对。对每对三角面投影到面法线、棱边叉积和共面时的边法向。沿有限方向求出所有禁止平移区间的并集，选择半径内最近的可行点。做法参考 Eberly 的[分离轴方法，第九节](https://www.geometrictools.com/Documentation/MethodOfSeparatingAxes.pdf) 及 Müller 等的[位置约束投影](https://matthias-research.github.io/pages/publications/posBasedDyn.pdf)。
2. 对每个三角面对保留一条可分离半空间。对整段求位移、一次差、二次差平方和的加权最小值，通过对偶优化平滑。必要时沿可行初值到候选的线段缩短移动。未能找到解的帧固定在刚体位置。求解器不读取作者位置作为候选，也不按工程名称、角色或帧号选择策略。
3. [check_contact.py](check_contact.py) 用独立的点面、边面和边边几何检测复核四手，每帧重算掌垫和最近手指顶点。保留原始双手间的检测，腕转以道具位置与掌部位置匹配原始存档。相交对数只记录离散作品帧，不能覆盖帧间穿过、完全包裹、退化或重合面。可参考 [IPC 论文](https://ipc-sim.github.io/) 和 [IPC Toolkit](https://github.com/ipc-sim/ipc-toolkit) 做连续检测。当前实现未采用 IPC 的完整求解，不能保证连续无穿入。

这次实测仅平移道具，没有重算全身、手指、手套或双手之间的避让。剩余的手套相交集中于接收者正在靠近的时刻。后续应让未持有手和肩肘参与求解，再读回最终蒙皮验证。
