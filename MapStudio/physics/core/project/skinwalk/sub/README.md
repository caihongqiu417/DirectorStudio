# 逐个求解子步核对脚与木箱

读取既有 Unity CPU 蒙皮缓存，无需再次启动 Player。演员的手排动作、身体、走位和道具几何须与采样时一致。脚与小腿用最终蒙皮三角面，木箱用模型三角面。子步中的演员顶点由相邻作品帧线性插值。刚体直接读取实际求解轨迹。

## 使用

从 `MapStudio/physics` 运行。依赖沿用[整帧核对](../README.md)。独立读取冲量还使用本机 Node 24 和项目已有的 Rapier SDK。

```powershell
$project = Join-Path $HOME 'Documents/ZaojingReview/CinePhysics-1213/core/project'
$sub = 'core/project/skinwalk/sub'
$trial = "$project/motionfit/test-tU3YVm"
python -B "$sub/check.py" sample-zx334j1m "$trial" --glob "*-4,240.json"
python -B "$sub/test_sub.py"
```

`check.py` 输入 `i-*.json`，其中 i 对应缓存 `walk-i`。每份包含作品帧 `frames`、有正冲量的帧 `hits` 和求解器导出的 `subframes`。每个子步有 `tick`、`step`、`steps`、`position`、`rotation`、`scale`、`id`。第 t 帧的第 k 个子步表示从 t−1 到 t 的 k/steps 时刻，编号从 1 开始。位置按模型原点，SDK 右手系米，四元数 XYZW。脚本验证子步连贯性和每帧末端位姿。没有第 −1 帧时保持第 0 帧的演员。刚体端点不做线性插值。

默认计算所有有冲量的帧以及前后各一帧，保留窗口起点。`--padding 0` 缩到有冲量的帧，`--all` 检查全部可用子步。无触发帧的对照自动检查完整轨迹。各帧只保留四个足胫分区，分区定义和全局面编号继承原缓存。未检查两次子步采样之间的连续扫掠。面配对数不能代表穿入深度。

## 区分首次接近和实际冲量

`firstSubstep` 可早于第一次正冲量。SDK 的接触摘要累计整帧，`observations` 只标注该摘要中的首个接近时刻。独立复算用 `trace.mjs` 在当前 Node 进程内观察 `collect` 之后的冲量累计值，逐子步取差，逐帧清零。不修改 SDK 文件。要求重放的每个作品帧、接触摘要和可供对照的全部子步位姿与原试拍精确相等。成功后，`resolved` 才会列出有冲量的实际子步。每个子步可有多个分片受力。

```powershell
$src = "$project/contact/replay-Xq62VW"
$fit = "$project/motionfit/bind-ttlzzpgk"
node --single-threaded "$sub/trace.mjs" "$src" "$fit" "$trial" "--only=4,240"
python -B "$sub/check.py" sample-zx334j1m "$project/skinwalk/sub/trace-wcWYan" --all
python -B "$sub/table.py" check-j45c0zgy
```

每次运行都产生新目录。将示例中的 trace 和 check 目录替换为前一步打印的名称。产物在 `$project/skinwalk/sub`。已对同一试拍跑过 `check.py` 时，可用 `python -B "$sub/join.py" <原试拍目录> <trace 目录名> <check 目录名>` 复用原距离。它要求原始文件 SHA-256、所有子步位姿、帧、命中摘要相同。

## 两件 4 毫米候选

本次输入为 20 片绑定、9 毫米采样设置、4 毫米触点半径、240 Hz，每条 72 帧，24 fps。两份共 1440 个子步，与原试拍全部一致。任一子步的双脚及小腿均未检出与木箱三角面相交。

| 作品 | 第一次正冲量及该步末间隙 | 全程最近间隙 | 整数帧最近 | 有正冲量的子步数与间隙范围 |
| --- | --- | --- | --- | --- |
| Einar | 左胫 F25 步 7/10，5.718 毫米 | 左靴底 F26 步 8/10，0.431 毫米 | F26，3.060 毫米 | 13 步，0.859 至 11.786 毫米 |
| Sintel | 左脚 F25 步 5/10，4.840 毫米 | 左靴 F62 步 9/10，3.153 毫米 | F62，3.202 毫米 | 16 步，3.153 至 9.928 毫米 |

Einar 最近的一步没有新增冲量。F62 步 1 存在 11.786 毫米间隙时仍有正冲量。Sintel 的第一次接触窗口和全片最近时刻不同。刚体在每步末端记录，误差包括演员线性插值、碰撞体近似和可能的步内分离。数值不能说明求解过程中某个瞬时也有同样的间隙。

- `trace-wcWYan/` 有逐步刚体轨和冲量增量。
- `check-j45c0zgy/summary.json` 汇总各窗口，`*.steps.json` 记录足胫距离、来源、时间和冲量，`*.jsonl` 同行记录各材质最近三角形和世界点。
- `table-52z2bwxs/steps.csv` 有 1440 行，含 29 个有正冲量的子步。
- `tests-7zd5c68s/` 来自两项自动化测试，覆盖首个接近与首个冲量不同、演员线性插值、真实刚体位姿、缺步、末端不匹配和等效反号四元数。

## 对照

旧版 `test-jZPSBE` 的八组全步结果在 `check-osqy0e6j`，复演缓存为 `trace-w0yMDB`。32 片盒体 `test-aMXZzF` 的四组 240 与 480 Hz 将 4320 子步全部重放，`check-ad9ul5g5` 无相交。Einar 首冲末端仍分离 22.472、21.956 毫米，Sintel 为 23.648、23.407 毫米。

```powershell
node --single-threaded "$sub/trace.mjs" "$src" "$project/motionfit/bind-xy74xqto" "$project/motionfit/test-aMXZzF" 2
python -B "$sub/check.py" sample-zx334j1m "$project/skinwalk/sub/trace-PgNY0v"
python -B "$sub/boxes.py" sample-zx334j1m "$src" "$project/motionfit/bind-xy74xqto" trace-PgNY0v check-ad9ul5g5
```

额外数字参数以毫米指定预测距离，另跑原走位零外扩量对照。只要求基准复演逐项相等。结果在 `check-fp_t7yr2`。20 毫米改为 2 毫米，首次正冲量子步均未改变，同一时刻间隙变化最多 0.032 毫米。Einar 480 Hz 的箱子首尾位移由 0.993 米增至 1.715 米。此处缩小预测距离对首碰误差改善有限。`boxes-e1e5lqxp/gaps.json` 将首次受力关节所属的近似盒和最终足胫分别对照木箱网格和木箱包围盒。演员分片盒到木箱盒只有 0.109 至 0.461 毫米，而最终足胫到木箱盒有 20.356 至 22.048 毫米。

触点半径 2 毫米配 240 Hz 和 3 毫米配 480 Hz 的四份对照在 `impulse-vcbhoro8/report.json`，对照来源为 `trace-wNvULX` 与 `check-10v7bfm_`。Einar 两条分别有 9、15 个采样点相交，峰值 21、11 对。Sintel 两条均未检出相交。此组改变了半径和频率两个条件，不能从中单独推断半径的作用。
