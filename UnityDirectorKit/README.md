# Unity 导演工作台

玩家在独立 Windows 客户端编辑地形、参考图、演员走位、技能、镜头和灯光，并保存为可重开的 `.director.json` 工程。这个目录提供制作客户端的 UPM 包。运行已构建的 Win64 客户端时，玩家无需安装 Unity。

## 直接试用

下载并解压 [Windows 客户端 0.2.1](https://github.com/caihongqiu417/DirectorStudio/releases/download/director-map-scale-2026-12-11/DirectorWorkbench-Windows.zip)，双击「启动.cmd」。在右上角点「新建」从空场开始，或点「打开」选择随包的六份可编辑作品。已有 Unity 项目可以从 Package Manager 的 **Install package from tarball** 安装[同版 UPM 包](https://github.com/caihongqiu417/DirectorStudio/releases/download/director-map-scale-2026-12-11/com.cinematic.director-0.2.1.tgz)。[接触排演方法与验收](CONTACTS.md) · [海岸和群戏制作记录](FILM_REVIEW.md) · [地编与灯光研究](REFERENCE.md)

在「地图 → 场景」选自己的俯视图，展开「图幅与标尺」。可直接填写图像长边米数，也可在图中点两个位置，用实际距离定尺。点舞台平面图放置图心，确认视口黄框，再按「用这张图生成地形」。换一张图时，框外仍露出原先的地表，作者另画的道路和高地可以继续调整。打开旧工程会保留它排演时的比例。[两种图幅与旧工程的实测](Tools/VerifyMapFootprint/README.md)

- 《岸边扶臂》在 2.40 秒处让手掌跟住另一演员的护臂。从「演员 → 手脚接触」可以换手、换表面、缩短扶住对方的时间，或指定碰到对方才播放反应。[工程](Examples/ForearmContact.director.json) · [客户端生成的 1080p MP4](Examples/ForearmContact.mp4)
- 《两种骨架的接触》让 Einar 触到骑士头盔，再让骑士走开。前后机位可以分别观察掌垫、手指、头盔边缘及松手。[工程](Examples/TwoRigContact.director.json) · [正面](Examples/ContactFront.mp4) · [反面](Examples/ContactReverse.mp4)

- 《六人群戏》由三个对戏组合构成。一位演员的波环先后传到三人。试着挪开其中一人，再播放同一段，检查受击时刻。[工程](Examples/EnsembleSix.director.json) · [7.54 秒原速回放](Examples/EnsembleSix.mp4)
- 《双池步道》从一张有两个水池的俯视稿起步。打开「地图 → 场景 → 图幅与标尺」可看到原图两点之间标定的 10 米；换到「画路线」能查看沿岸路线，并让 Einar 去程、回程各走一次。[图幅与操作实录](MAP_SCALE.md)
- 《潮岸交锋-海风》保留了五个跟拍关键帧。打开「灯光 → 天空与远景」换天空，或在「地图 → 改地形」用米调整路肩。[工程](Examples/TideCoast.director.json) · [13.04 秒原速回放](Examples/TideCoast.mp4)
- 《受击排演》包含三次施放。打开「技能 → 对手受击」，把第一招从侧身轻击改为后撤，再改变权重和收回时间。发布包自带初始版，附加工程保存了同一轮修改，两个文件只差六项受击参数。[随包初始工程](Examples/ReactionRehearsal.director.json) · [编辑后的对照工程](Examples/EditableReactions.director.json)

另有一份用画师原稿做的日间山居练习。在 GitHub 工程文件页点下载原始文件，放入客户端旁的 `Projects`，从「打开」选择它。「地图 → 场景 → 多视图参考板」内保留了 David Revoy 为《Spring》画的整幅山居、可编辑标记和空白舞台。[山居工程](Examples/Spring/SpringEnvironment.director.json) · [原画、署名与许可](Examples/Spring/ARTWORK.md) · [从环境原画搭景的研究](REFERENCE.md#从画师的工作顺序设计地编)

在「镜头」底部选 540p、1080p 或 2160p，然后点「录制排演」。工作台用导演相机逐帧重绘，保留 JPG 或无损 PNG，并可在后台通过 Windows Media Foundation 合成无声 H.264 MP4。可以在合成时继续编辑，点「打开输出目录」查看影片与原帧。[视频导出实现与测量](Tools/WindowsMovie/README.md)

## 构建和启动

安装带 Windows Build Support 的 Unity 6 和 Python 3。项目使用 Built-in Render Pipeline，实测版本为 6000.2.6f2。先执行 `git lfs pull` 下载模型与贴图。进入 `UnityDirectorKit` 目录，在 PowerShell 中运行：

```powershell
$unity = Read-Host '请输入已安装的 Unity.exe 完整路径'
$hostProject = Join-Path $env:TEMP ('director-host-' + [guid]::NewGuid())
python Tools/build_client.py --unity "$unity" --host "$hostProject" --out Builds/Windows/Director.exe
& .\Builds\Windows\Director.exe -director-workspace "$PWD\Works"
```

构建脚本在指定的独立宿主内建立场景并配置 UPM 依赖。请为 `--host` 选择一个新的空目录。将 `Builds/Windows` **整个文件夹**交给玩家。省略 `-director-workspace` 时，工程保存在 Unity 的应用数据目录下的「作品」文件夹。

已有 Unity 宿主可在 Package Manager 中选择 **Install package from disk**，打开 `Packages/com.cinematic.director/package.json`。通过菜单「GameObject / 影视 / 导演工作台」放入组件，或在运行时调用 `DirectorWorkbench.Open()`。地图、演员、技能和灯光通过同一工作台公开给宿主使用。素材可在运行时通过 `CastWorkbench.RegisterAppearance`、`MapWorkbench.RegisterPlacementPrefab` 和 `MapWorkbench.SetArtKit` 替换。语义工作进程为可选组件，此目录中的客户端可直接运行手工编辑功能。

## 动态验证

仓库另有一个使用真实 Einar 蒙皮的 HDRP 17.2 独立实验。镜头完整拍下抬腿到收腿，按 24 fps 回放。可以比较第 0、13、26 帧的光追轮廓和同一姿态冻结后的几何，并查看倒带重拍结果。0.2.1 下载包沿用 Built-in 渲染器。[27 帧原速动作](Examples/Verification/SkinnedFilm/Einar-Sweep.mp4) · [蒙皮、材质与实测条件](Tools/VerifySkinnedFilm/README.md)

0.2.1 发布包在两个独立 Unity 6000.2.6f2 宿主中从压缩包安装。一份是空场，一份已有相机和碰撞体。两边都构建 Windows Player，打开《岸边扶臂》并检验接触。关闭工作台后原相机恢复了剔除掩码，射线仍能命中宿主里的箱子。[本次安装与运行回执](Examples/Verification/MapFootprint/installation.json) · [0.2.0 记录](Examples/Verification/upm-install.json) · [复测步骤](Tools/VerifyUPM/README.md)

以下命令使用独立宿主构建测试 Player。同机位演员取景与技能测试会重新打开保存的作品。技能测试另需 Pillow 和可在终端调用的 FFmpeg。

```powershell
python Tools/VerifyShotSubjects/verify.py --editor "$unity" --host "$env:TEMP\director-subjects-test"
python Tools/VerifyFocal/verify.py --editor "$unity" --out "$env:TEMP\director-lens-test"
python Tools/VerifySkillContacts/verify.py --editor "$unity" --out "$env:TEMP\director-skills-test"
```

验证演员在台地、路面与桥上的支撑时，将 `Tools/VerifyCastGround/CastGroundCheck.cs.txt` 复制到一个空测试宿主的 `Assets/CastGroundCheck.cs`，按前述方法为该宿主构建。运行客户端时增加 `-audit-cast-ground <空结果目录>`。它将写入两个可编辑工程、逐帧 CSV 与 PhysX 回执。双向试走另用 `Tools/VerifyMapWalk/WalkPlayerAudit.cs.txt`，复制为 `Assets/WalkPlayerAudit.cs` 后以 `-audit-map-walk <空结果目录>` 运行。

## 素材署名及许可

模型、动作、贴图、地图参考图的具体来源与许可见[素材清单](ThirdParty/ASSETS.md)。Blender Studio 的 Einar 使用 CC BY 4.0，随作品再分发时请保留作者署名、来源、许可和改动说明。[Einar 原署名](Packages/com.cinematic.director/Runtime/Resources/CinematicGuest/Einar-Credits.txt)
