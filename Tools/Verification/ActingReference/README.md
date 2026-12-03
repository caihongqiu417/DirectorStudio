# 一次握手的来源与点头修订

单人向前伸手的身体动作来自 Carnegie Mellon University Graphics Lab Motion Capture Database，动作为演员 79 的第 06 条 *hand shake*。作者在相同摄影机下叠加了一条头部点头曲线。沈渡使用导演片场内置的 HarborPilot。4 秒的作品包只需外带这一条 BVH，原始动作、选段、速度和本地颈部映射均可继续编辑。[CMU 官方动作记录与 60 Hz 说明](https://mocap.cs.cmu.edu/search.php?subjectnumber=79) · [现场录像](http://mocap.cs.cmu.edu/subjects/79/79_06.mpg) · [动作库使用条款](https://mocap.cs.cmu.edu/)

The data used in this project was obtained from mocap.cs.cmu.edu. The database was created with funding from NSF EIA-0196217. 原 AMC 由 CMU 发布，BVH 格式转换由 Bruce Hahne（cgspeed）完成。本仓库提供验证脚本；下列固定版本的 BVH 与作品包内动作逐字节一致。CMU 允许将动作纳入商业作品，并限制直接转售动作数据，包含已转换的版本。[原 AMC](http://mocap.cs.cmu.edu/subjects/79/79_06.amc) · [格式转换作者](https://sites.google.com/a/cgspeed.com/cgspeed/motion-capture/cmu-bvh-conversion) · [BVH 固定版本](https://github.com/una-dinosauria/cmu-mocap/blob/09a07f54f3bbb58797325f009282d0b2048a2871/data/079/79_06.bvh)

## 在工作台看颈部映射

打开作品包并把时间尺拖至第 37 帧。选沈渡的「表演」，打开「外部动作库」，选「CMU 79_06 · 握手」。在「骨骼对应」里把「身体关节」切到「颈」。包内保存了 `Neck1`。先试「自动识别」，关闭面板，观察从颈根到上胸的折角。拖过第 0、37、79 帧，再回到「颈」，搜索 `Neck1`，点击对应源骨。回到相同三帧，对照胸口、后颈的连续轮廓和右手伸出时的方向。这个操作修改该外部动作的对应关系，项目内使用相同动作的片段都会收到修改。想留两个版本时先另存。

这条 BVH 的 `Spine1 → Neck` 局部位移为零，`Neck → Neck1` 长 1.8074，`Neck1 → Head` 长 1.8068，单位沿用源 BVH。片场按关节间的静止姿势方向建立重定向轴。两点重合时，这一段给不出方向。刚导入时可以设计一个可撤回的预览提示，仅在胸颈原点重合、颈至头只有一个中间关节且两段偏移同向延伸时显示该候选。让作者在当前镜头预览后确认。源骨骼可能有重合旋转控制轴，它们仍参与角色运动。几何条件本身不能证明所有作者意图。[现有重定向求值](../../../Assets/Runtime/ActorMotionRetarget.cs) · [工作台的骨骼对应](../../../Assets/Runtime/DirectorWorkbench.Bvh.cs)

`check_neck.py` 是独立的只读验证。CMU 这一条给出 `Neck1` 候选。第二副有独立颈段的 Mixamo 命名骨架、已手选的映射，以及额外构造的分叉颈都没有提示。本次客户端仍由导演手选。原件的身体动捕没有真人指尖测量，画面也没有第二位演员手掌接触。

## Ellie 的资产边界

Blender Studio 发布的 `Ellie.blend` 含 36 个单帧姿势、17 段用于约束的 Action 和一个空材质 Action。该角色文件的骨架没有活动 Action，也没有 NLA 片段。另一个 3 秒验证镜头使用从作者姿势烘成的五个形态键，在本地重新编排了眨眼和嘴角时间。该镜头与上述真人身体动作属于不同的工程。Ellie 模型与作者姿势使用 CC BY 4.0，署名 © Blender Foundation / Blender Studio。片场已对模型进行转换、精简与形态烘焙。[原作者资产](https://studio.blender.org/characters/ellie/v1/) · [原作者绑定说明](https://studio.blender.org/blog/rigging-sprite-fright-video-introduction/) · [片场的实际转换脚本](../../convert_ellie.py)

## 在 Windows 复算

从仓库根目录运行。源文件预期放在 `Evidence/ActingReference08/Sources/79_06.bvh`，SHA-256 为 `4f5e953201f49e2b467395d2183b8324fe53d42a89965d5c943190303ce518ce`。正式 Player 需可运行 D3D11。视频核验使用 ffmpeg、Python、NumPy、Pillow。工作台窗口验证另需 pywin32 与 psutil。只读清点作者绑定时，Blender 5.0.1 以禁用内嵌脚本的方式打开原文件。完整角度验收需要对应 Unity Editor/Data 的编译工具，生成临时探针副本。

```powershell
$out = 'Evidence/ActingReference08'
New-Item -ItemType Directory -Force "$out/Sources" | Out-Null
Invoke-WebRequest 'https://raw.githubusercontent.com/una-dinosauria/cmu-mocap/09a07f54f3bbb58797325f009282d0b2048a2871/data/079/79_06.bvh' -OutFile "$out/Sources/79_06.bvh"
$tool = 'Tools/Verification/ActingReference'
$player = 'Build/Windows/DirectorStudio.exe'
& $blender --background --factory-startup --disable-autoexec $ellieBlend --python "$tool/inspect_ellie.py" -- "$out/原作者工程清点.json"
python -X utf8 "$tool/make_study.py" --repo . --player $player --out $out
python -X utf8 "$tool/verify_study.py" --repo . --player $player --out $out --editor-data $unityEditorData
python -X utf8 "$tool/check_neck.py" "$out/Sources/79_06.bvh" 'Assets/StreamingAssets/Examples/Motions/6774dd91a6f69d2a9a112353200614612a98334a937d6b08e1373ecba8eb2b40.bvh' "$out/颈段候选实测.json"
python -X utf8 "$tool/package_study.py" --player $player --project "$out/导演修订.director" --out "$out/作品包重验"
python -X utf8 "$tool/compare_reopened.py" --player $player --project "$out/导演修订.director" --out "$out/作品包重验"
```

`$blender`、`$ellieBlend`、`$unityEditorData` 由本机安装和原件路径决定。打包输出目录需没有同名包。打包器实测通过「作品文件 → 打包可编辑作品」和系统文件窗口，用另一份初始不存在的 LocalLow 素材缓存重开，再另存原工程。两个测试副本只有 Unity 公司名不同，EXE 和运行时程序集按 SHA-256 确认与正式构建相同。

本次实测的角色、视频、截图和 JSON 位于 `Evidence/ActingReference08/`。第 37 帧点头修订使头部多转 13.185°。右肩、上臂、前臂和手的最大局部角差均小于 0.000003°。原动作的右前臂与移除动捕的对照相差最高 66.98°。接收端另存工程保留包内完整 JSON 和 BVH。最终 08 便携版在 640×480、24 fps 下分别导出发送端与接收端工程，逐帧比较完整的 96 帧，平均 RGB8 通道绝对差为 0.083，单像素任一通道相差超过 8 的比例为 0.0294%。资源署名与重开结果、颈段检查、逐帧画面测量分别在 `作品包复开验收.json`、`颈段候选实测.json`、`收件端成片复核.json`。
