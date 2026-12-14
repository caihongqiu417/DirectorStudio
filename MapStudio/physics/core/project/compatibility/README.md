# 单文件导演作品兼容性复核

对照 2026-12-14 工作区的 `Assets/Runtime` 与两份交接作品。取罗盘、青釉杯的 `exact480` 各做一组原件与一组扩展副本。每组用独立的 CPU Player 打开、另存到新包、再次打开，并逐帧读回。使用原生的 `DirectorApp.OpenPackagePath` 和 `SavePackagePath`，测试代码替换界面启动组件并重定向存储位置。播放器复用本机 `Build/Windows` 文件和当前 C# 源码重新编译。没有修改安装目录中的程序集。

## 手与手臂

| 本轮检查项 | 结果 |
| --- | --- |
| `actors[].poses[].joints[]` | 第 41 帧启用单帧测试键。给方右上臂、前臂、腕的实测局部转角分别为 7.0000003°、11.0000004°、20.0000024°。前后各帧与未加测试键的版本相同。 |
| 普通姿势键中的手指名字 | 给 `RightIndexProximal`、`RightIndex1`、`RightThumbProximal` 各写入 35°。另存后键仍在，给方右腕下 19 个后代的局部旋转全部未变。手指会跟随手腕发生世界坐标变化。 |
| 另存前后 | 四组各 52 帧、24 fps，共 208 对作品帧。给方右上臂、前臂、腕与其后代的局部四元数、道具的世界位置与旋转全部相同。比较基于播放器导出的 JSON。 |

普通姿势的入口见 [ActorPoseRig.cs](../../../../../Assets/Runtime/ActorPoseRig.cs)。左右两侧可用 Shoulder、UpperArm、Forearm、Hand，按演员绑定轴叠加局部转角。可用 `delayFrames` 与 `curve` 调权。未注册的关节名不会执行。[ActorMotionRetarget.cs](../../../../../Assets/Runtime/ActorMotionRetarget.cs) 的 BVH 身体映射也只到腕部。

原生指骨有以下驱动途径。

- [交接](../../../../../Assets/Runtime/StagePlayback.HandGrip.cs) 可配置双方的 `GripPose`、`GripWeight`、`PalmSocket`、`ThumbSocket` 和 `IndexSocket`。姿势选项是 Keep、Hold、Pinch。掌垫、表面限位与两个指尖目标会继续作用。仅把姿势改成 Keep 不能排除其他约束。
- [表面持握](../../../../../Assets/Runtime/StagePlayback.SurfaceGrip.cs) 可设置道具局部握点、法线、切向、手掌间隙与握持强度。双人直接接触另有 [partnerGrip 和 targetGrip](../../../../../Assets/Runtime/ActorContact.cs)。
- [导入演员的源动画](../../../../../Assets/Runtime/ImportedActorAnimation.cs) 读取 GLB 节点变换。[动作区域](../../../../../Assets/Runtime/ActionRegions.cs) 左臂、右臂遮罩覆盖各自整条骨链及后代。因此可研究给演员自己的 GLB 增加指骨动画片段。使用这种方案时还要检查手臂覆盖与握持约束。此项仅核对源码，本实验未新增 GLB 动画。

## 输入与另存

| 输入 | 主程序的可见行为 |
| --- | --- |
| 片库演员 `casting:…` | [FilmCastPreset.BindTemplate](../../../../../Assets/Runtime/FilmCastPreset.cs) 将引用更换为 `castglb:<hash>`，登记 `importedCast`。另存时自动带上两份演员 GLB，共 121,409,964 字节。罗盘包从 48,523 增至 67,249,116 字节，杯包从 27,625 增至 67,231,621 字节。 |
| 原有道具模型、动作和两个演员的素材署名 | 本例均逐字节保留。作品说明和清单重建。宿主会补写若干默认字段，例如运动键的 inHandle 和 outHandle。 |
| 工程、演员、姿势、交接、道具、道具运动键各加一个未知字段 | 打开成功，另存后六个字段全部丢失。正式读写通过 [ProjectFiles](../../../../../Assets/Runtime/ProjectFiles.cs) 的 JsonUtility 序列化。 |
| 单独放在 `Credits/Independent.txt` 的文本 | 打开成功，另存后缺失。 |
| `publication.notes[].{name,text}` | 字段与中文内容保留，打包时生成 `Credits/作者附录-001.txt`，逐字节等于原始 UTF-8 正文。它只承载文本。 |
| 另加 `Extensions/check.json` 或未被引用的 `LookMedia/unused.img` | 包内清单合法，分别因未知类型和未引用素材被播放器拒绝，当前工程保留。 |

[包入口](../../../../../Assets/Runtime/ProjectPackage.cs) 限制路径，核对资源引用，按工程内容重新收集素材。[作者附录入口](../../../../../Assets/Runtime/DirectorApp.Package.cs) 从界面添加文本时限制为 256 KiB，[生成署名](../../../../../Assets/Runtime/ProjectPackageCredits.cs) 根据列表顺序命名，包内单个 Credits 文本上限 4 MiB。若需携带工作台数据，可经作者确认写入带版本、对象标识、单位和来源摘要的作者附录。保留原作者的其他附录。解析以正文中的版本和标识为准，不能依赖编号或摘要跨另存稳定。播放器不会自动执行附录。

当前运行时代码和 StudioBridge 中未找到从作品加载用户脚本、DLL 或动态注册逐指轨道的入口。造境的 [ZaojingStage.cs](../../../../adapters/director/ZaojingStage.cs) 与 [场景读取器](../../../scene/load.mjs) 有 `Credits/ZaojingStage.txt` 的专用读取约定。这个文件与其他散放文本面临相同的重打包风险。本轮实测的是独立文本，未单独重打包造境场景。

中间层复核了四组作品另存前后的八个包。`readPack` 与 `loadScene` 均读到两名演员、同一道具及 17 个运动键。使用旧镜头库的 `fromPackage` 配合 `renderStage` 和 `validate` 只认可原来的两份外形档，另存或人为扩展的六份均要求对应采样。接入时应使用新副本对应的采样和绑定。不能把资源集合或作者字段已经变化的包强行套回旧缓存。

## 带 cineArm 的新包在旧宿主中会怎样

复用相同程序集，单独检查 `bundle/sample-ms2Mhr/{0,1}.directorpack`。两包都在 `project.director` 末尾新增 `cineArm`，类型为 `cine/linked-arm@1`。取出这个字段后，两份工程内容分别与原有外形档一致。

旧版可打开这两份作品。每份 52 帧、24 fps，给方上臂、前臂、腕与 19 个手部后代的局部旋转和道具世界位置、旋转，与各自原有外形档的读数相同。**旧宿主另存会丢弃 cineArm**。另存后的全部 ZIP 条目逐一解压，均与对应无扩展原作的另存结果逐字节相同。重新打开后仍只有原有动作。需要保留带轨文件时，请另存新副本并保留带轨原件。本检查没有运行附加的手臂适配器。

## 复跑

在 `MapStudio/physics` 下运行。需要现有的 Python 3.10+、Unity 6.2 Roslyn、本机 Player、Node 和项目依赖。命令只适用于本次两份小型片库交接样本，输出应使用独立磁盘目录。

```powershell
$project = '替换为本机证据的 core/project 目录'
$out = Join-Path $project 'compatibility'
New-Item -ItemType Directory -Force -Path $out | Out-Null
$env:TEMP = $env:TMP = $env:MAP_DIST = $out
$src = 'core/project/compatibility'
$trial = Join-Path $project 'landing/trial-yMRLLp'
python -B -X utf8 "$src/audit.py" $out "$trial/0-exact480.directorpack" "$trial/1-exact480.directorpack"
$work = '填写上条命令打印的 audit- 开头的新目录完整路径'
python -B -X utf8 "$src/verify.py" $work
node --single-threaded "$src/ingress.mjs" $work "$project/intervals-DWUOFM"
python -B -X utf8 "$src/linked.py" $work "$project/bundle/sample-ms2Mhr"
```

[采样器](ReadbackProbe.cs) 通过 [隔离编译脚本](../player/run.py) 进入无图形模式。原档和正式程序集运行前后核对摘要。测试副本故意加了突变键，只用于判定哪些关节被执行。未进行影片审片、最终蒙皮相交、音画同步和 GPU 检查。

## 证据目录

相对于 `core/project/compatibility`，主记录为 `audit-z83cbn7m`。查看 `report.json`、`ingress.json`、`states.json`、`run.json` 和对应的 `*-resaved.directorpack`。四组原件、测试件及另存副本均保留。

第一轮同一进程连续打开四组时，片库模型被重复解压，记录的清理前目录大小为 1,705,092,377 字节，超过 1.5 GB 预算。核对内容摘要后已移除本次私有解压缓存中的重复演员模型，保留打包结果和共用模型缓存。复跑脚本改为逐份串行启动同一私有 Player，在每次退出后核对并回收重复解压件。`batch-pyjfhkra` 复测了罗盘和两个拒绝样例，52 帧一致，回收 121,409,964 字节。该批次与主记录解压内容完全相同的罗盘另存包仅保留主记录中的一份。

`linked-fldjdyrc/linked.json` 记录带轨文件的输入摘要、另存摘要、程序集标识和变化帧。两份新包的原件及旧宿主另存件均留在同目录。串行复用耗时 49.46 秒，回收 242,819,928 字节。可在不启动播放器的情况下用 `python -B -X utf8 "$src/linked.py" $work "$out/linked-fldjdyrc" --verify-only` 复核记录。三轮合计保留约 1.36 GB。
