# 用独立 Unity Player 复核道具轨

## 正式版与审片

[正向原速](~/Documents/ZaojingReview/CinePhysics-1213/core/project/player/surface-926t7nsc/review-40bbo1ym/front.mp4) · [反向原速](~/Documents/ZaojingReview/CinePhysics-1213/core/project/player/surface-926t7nsc/review-40bbo1ym/back.mp4) · [松手半速](~/Documents/ZaojingReview/CinePhysics-1213/core/project/player/surface-926t7nsc/review-40bbo1ym/release-half.mp4) · [逐项复核](~/Documents/ZaojingReview/CinePhysics-1213/core/project/player/checked-3dpiwwpt/report.json)

[正式三包](~/Documents/ZaojingReview/CinePhysics-1213/core/project/copy-bJRbtJ/report.json) 采用双人 F24 接空、退手 11 帧、F36 松手、F48 落地的方案。单人持杯至 F14，F15 松手。独立 [Player 回读](~/Documents/ZaojingReview/CinePhysics-1213/core/project/player/read-692g7e_v/summary.json) 编译 8.12 秒、运行 26.80 秒。相对导出的 16 + 16 + 33 个目标帧，世界位置误差全为 0 毫米，最大朝向差 0.00002022°、最大缩放分量差 0.000000358。另用原先盒体重新模拟时，罗盘末帧与成品相差 0.00428 毫米、0.00499°。独立求解与导出读回两列分别看。

视频依次播放罗盘、青釉杯，每段 52 帧，24 fps。三列依次为原片、换位后直接松手、换位后松手加 6 帧缓出。上排为实采关节的骨架示意和四手表面，下排为递出手跟踪近景，三列共用同一对机位。视频由 Unity 实际蒙皮和道具三角面用 CPU 重绘，使用检查色。第三列采自直接松手包的内存姿势键试验，已与独立打开正式包后的道具、四手数据逐帧对齐。最终骨架从正式包另采。

| 给方手套 | 直接松手 F36 / F37 | 缓出 F36 / F37 | 缓出 F36 表面最小间隙 | 缓出 F36 掌垫到握点 |
|---|---|---|---|---|
| 罗盘 | 183 / 178 对相交 | 0 / 0 | 5.82 毫米 | 10.12 毫米 |
| 青釉杯 | 118 / 101 对相交 | 0 / 0 | 5.51 毫米 | 9.91 毫米 |

[四手逐帧记录](~/Documents/ZaojingReview/CinePhysics-1213/core/project/player/surface-926t7nsc/geometry.json) 覆盖 F0–51。松手附近 F35–42 四手与道具未检出相交。**旧动作中仍有相交**，罗盘 F3–8，杯 F6–7、F20。只检查每个作品帧的三角面，未检查帧间连续扫掠、衣袖、躯干或手与手。三角形按三个顶点均有至少一半权重绑定于腕骨子树选入，配对数不能代表穿透深度。近景的精确距离仅在 20 毫米内计算。原片道具已经交到接方时，局部镜头仍跟随递出手。

### 缓出键

[生成方法](RelaxProbe.cs) 在第一帧自由运动时，分别读取真实松手与临时延长持有的局部骨骼旋转。用导演现有的 [PoseDifference](Assets/Runtime/ActorWristPose.cs#L40) 反解上臂、前臂和手腕三个关节偏移，并通过 JSON 重新加载姿势键。所选 [普通姿势键](~/Documents/ZaojingReview/CinePhysics-1213/core/project/player/read-yqcorf3f/0-pose-100-6.key.json) 设置 start=36、fadeIn=0、hold=1、fadeOut=6、weight=1。仅适用于已核对的这一组骨架、动作、松手时刻和走位。

两份镜头 F35→36 递出者掌移从 48.65 降至 1.23 毫米，腕部相对前臂转角从 11.09° 降至 0.22°。F36–42 最大掌移降至 12.05 毫米，最大相对转角降至 2.67°。局部肘腕与腕到中指根夹角的单帧变化峰值由 0.279° 增至 0.771°，全片峰值不变。[候选对照](~/Documents/ZaojingReview/CinePhysics-1213/core/project/player/read-yqcorf3f/pose-report.json) 保留了未采用版本。接收者和道具全程未变，给方只有右前臂、手腕与 15 个指骨位置在 F36–41 发生变化。

### 整身坐标

[六份 SDK 骨架](~/Documents/ZaojingReview/CinePhysics-1213/core/project/player/joints-2d5j2bk0) 分别名为 `0.original.json`、`0.approved.json` 等，编号 0、1、2 对应罗盘、青釉杯交接和单人持杯。`frames[tick].actors[].joints` 以骨名为键，值为已转成 SDK 右手系的世界米坐标数组，Y 向上。无需再次反射 X。`bindings[actorId]` 对照原始骨名，`packageSHA256` 标识包。手指按 Left/Right、Thumb/Index/Middle/Ring/Little、1–3 命名。Einar 左手缺无名指绑定，未补虚拟骨。六份合计 304 个作品帧，所有关节倒序采样完全一致。

## 复现

从仓库根目录运行。依赖本机 `Build/Windows`、Unity 6.2 的 Roslyn 编译器、Python 3.10+、Node 和项目已有的物理依赖。表面检查和影片还用到 NumPy、SciPy、Pillow、FFmpeg 和 ffprobe。输出根目录为 [player](~/Documents/ZaojingReview/CinePhysics-1213/core/project/player)，每次新建子目录，专用 Player、运行时源码副本、输入副本、缓存和日志都留在其中。

```powershell
$root = "$HOME/Documents/ZaojingReview/CinePhysics-1213/core/project"
$env:TEMP = $env:TMP = $env:MAP_DIST = "$root/player"
$script = "MapStudio/physics/core/project/player/run.py"
python -B -X utf8 $script
python -B -X utf8 $script --windows --lengths 6 8 10 11 12
python -B -X utf8 $script --inputs "$root/copy-bJRbtJ"
python -B -X utf8 $script --wear-only "$root/copy-bJRbtJ/2.directorpack"
```

第一条采原包、只移动接收者、明确接空、提早截断。第二条保留原交接帧和接近时间，改变退手时间，额外复核原定 16 帧。第三条读新目录的 `0.directorpack`、`1.directorpack` 及可选的 `2.directorpack`，有同名 `.frames.json` 时逐帧核对目标轨。第四条单独核对持杯。双人场景的原始试验时间和刚体参数从 `core/ensemble02` 的原版与换位版读取，可用 `--takes` 指定该组文件所在目录。

以下命令可接着重做整身与表面检查。每个运行目录取上一条命令输出的首行。原片和正式包只读。直接松手的副本 `copy-kaXpdE` 用于试验候选姿势，正式副本 `copy-bJRbtJ` 已写入选定键，不要重复追加。

```powershell
$src = "MapStudio/physics/core/project/player"
$env:OMP_NUM_THREADS = $env:OPENBLAS_NUM_THREADS = '1'
$final = (python -B -X utf8 $script --inputs "$root/copy-bJRbtJ")[0]
$trial = (python -B -X utf8 $script --inputs "$root/copy-kaXpdE" --relax)[0]
python -B -X utf8 "$src/relax.py" $trial
$rig = (python -B -X utf8 "$src/joints.py" "$root/copy-bJRbtJ")[0]
$direct = (python -B -X utf8 "$src/joints.py" "$root/copy-kaXpdE" --direct)[0]
$mesh = python -B -X utf8 "$src/surfaces.py" --inputs "$root/copy-kaXpdE" --approved "$root/copy-bJRbtJ"
python -B -X utf8 "$src/mesh_check.py" $mesh
$views = (python -B -X utf8 "$src/raster.py" $mesh)[0]
$video = python -B -X utf8 "$src/film_mesh.py" $views --rig $rig $direct
python -B -X utf8 "$src/verify_delivery.py" $final $rig $direct $mesh $video
```

要复现写包前的内存试验，将 `surfaces.py` 的 `--approved "$root/copy-bJRbtJ"` 换成 `--keys $trial`。旧证据目录不覆盖。

## 采样方式

[run.py](run.py) 复制 Player 与当前工作区的 `Assets/Runtime`、`Assets/Art`，在副本中把草稿和资源目录重定向到本轮缓存，将两个界面组件换成 [ReadbackProbe.cs](ReadbackProbe.cs)。私有副本调用 `OpenPackagePath`，等待实际解压、校验、资源导入和回放准备完毕。每个作品帧调用 `Seek`，再逆序读回同一段。对照只在内存修改，每版重开解压后的工程，原包和正式程序集的 SHA-256 前后复查。以 `-batchmode -nographics -disable-gpu-skinning -noaudio -job-worker-count 1` 启动，检查 `NullGfxDevice`。无渲染，日志中的着色器警告符合此模式。只能验算运动数据，不能据此认定画面、指尖蒙皮或遮挡通过审片。

- `*-read.json` 的 `forward[tick]` 是实际根节点世界位置、旋转、缩放与四手掌心、腕、前臂。Unity 左手系，Y 向上，米，四元数 xyzw。转到 SDK 时位置取 `[-x,y,z]`、旋转取 `[x,-y,-z,w]`，缩放沿用原值。腕转按四元数最短转角计算。相对前臂转角另用 `inverse(elbow.rotation) * hand.rotation` 计算。掌心取自 `TryGetHandPoint`，与最终蒙皮的掌垫测量分开。
- `*-uncut.json` 只在副本内把交接截止改成持续，便于定位退手和取消握持的差异。对照中未写自由运动关键帧的版本，截止后道具会回到作者原始位置。这一段不可当作物理落体。
- [landing.mjs](landing.mjs) 以最后两帧实控的道具根姿态及盒中心偏移求初速，采用同一 240 Hz 刚体配置，地面 Y=0 米，质量按 1 千克试算。最后持有帧 R−1 作为初态，积分一次后写入 R。落地按首次正冲量估计，接触后剩余帧数不含落地本帧。这里的地面与质量是试验设置。

## 退手时长实验

[原始控制组](~/Documents/ZaojingReview/CinePhysics-1213/core/project/player/base-v7j667bq/summary.json) 中两包只将接收者沿 Z 移动 20 厘米，Unity 原交接仍会成功。以下接空方案均显式指定 `missOnPurpose`，演员会重新求姿。原片为 24 fps，F0–51，F24 交接。角度按罗盘、青釉杯顺序列出。

| 退手 | 末次持有 | 首个自由帧 | 接收方左腕全段最大单帧转角 | 预测落地 | 余帧 |
|---|---|---|---|---|---|
| 原版接住 | F51 | 无 | 26.79° / 26.78° | 无 | — |
| 直接截断 | F25 / F26 | F26 / F27 | 150.15° / 149.95° | F38 / F39 | 13 / 12 |
| 6 帧 | F30 | F31 | 62.58° / 64.04° | F43 | 8 |
| 8 帧 | F32 | F33 | 49.46° / 50.56° | F45 | 6 |
| 10 帧 | F34 | F35 | 41.81° / 41.70° | F47 | 4 |
| 11 帧 | F35 | F36 | 39.96° / 40.28° | F48 | 3 |
| 12 帧 | F36 | F37 | 36.31° / 36.16° | F49 | 2 |
| 原定 16 帧 | F40 | F41 | 27.77° / 27.86° | F53 | 缺 2 |

固定 52 帧、落地后至少留三帧时，推荐 11 帧。F35→36 给方右腕世界转 0.312°、相对前臂 11.088°，右掌移 48.65 毫米。接方左腕和掌心不动，但 F30 的退手仍明显快于原片。给方握持姿势与掌垫补偿会在取消持有时同时消失，见 [StagePlayback.HandGrip.cs](Assets/Runtime/StagePlayback.HandGrip.cs#L24)。若允许延长镜头，原定 16 帧的峰值更接近原片。

[6 和 8 帧](~/Documents/ZaojingReview/CinePhysics-1213/core/project/player/windows-jv7slojk/summary.json)、[10 和 12 帧](~/Documents/ZaojingReview/CinePhysics-1213/core/project/player/windows-1scmwhce/summary.json)、[11 帧](~/Documents/ZaojingReview/CinePhysics-1213/core/project/player/windows-m5p01wit/summary.json) 均正反向逐帧一致。[collect.py](collect.py) 核对运行时源码、Player、原包散列与重复轨后，把各方案的 [实测 JSON](~/Documents/ZaojingReview/CinePhysics-1213/core/project/player/samples-frefgbgz/provenance.json) 复制到同一新目录，供主线读取。

首轮 [三份副本](~/Documents/ZaojingReview/CinePhysics-1213/core/project/copy-AECgtq/report.json) 取 8 帧退手。独立 Player 用时 26.08 秒，另编译 9.64 秒。[核对结果](~/Documents/ZaojingReview/CinePhysics-1213/core/project/player/read-uq2pzim_/review.json) 中，双人各 19 个、单人 33 个自由运动帧相对导出目标的位置误差均为 0 毫米。朝向最大差依次为 0.004694°、0.000010°、0.013434°，主要出现在接近 ±90° 的欧拉角分解。单人 F0–14 握持和蒙皮校准有效，手与杯和原片逐帧相同，F15 起解除握持。三份作品正反向数据完全相同。
