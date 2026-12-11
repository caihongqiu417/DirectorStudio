# Unity 导演工作台

玩家在独立 Windows 客户端编辑地形、参考图、演员走位、技能、镜头和灯光，并保存为可重开的 `.director.json` 工程。这个目录提供制作客户端的 UPM 包。运行已构建的 Win64 客户端时，玩家无需安装 Unity。

## 直接试用

0.2.5-pre.1 源码可以在群戏中单独改一次施放。打开《双霜环共享》，到「技能 → 演出里的施放」选第二次，点「仅调整这次」，再改半径、受击动作和持续时间。打开《双霜环变奏》可以继续修改已经独立出来的这一招。[完整动作与修改记录](Examples/Verification/SkillVariants/README.md) · [后续计划与验收标准](ROADMAP.md)

下载 Windows 完整包，解压后双击「启动.cmd」。点「新建」从空场开戏，或点「打开」继续编辑随包的 16 份作品。完整包包含普通工作台和 HDRP 电影组件。日常用集显或普通独显剪排时也可选轻量包；从「镜头」调用路径追踪需要支持 DirectX 12 硬件光追的 Windows 显卡。已有 Unity 项目可在 Package Manager 用 **Install package from tarball** 安装同版 SDK。[0.2.4 Windows 完整包](https://github.com/caihongqiu417/DirectorStudio/releases/download/director-workbench-0.2.4/DirectorWorkbench-Windows.zip) · [轻量工作台](https://github.com/caihongqiu417/DirectorStudio/releases/download/director-workbench-0.2.4/DirectorWorkbench-Light.zip) · [单独补装电影组件](https://github.com/caihongqiu417/DirectorStudio/releases/download/director-workbench-0.2.4/DirectorFilm-Windows.zip) · [Unity SDK](https://github.com/caihongqiu417/DirectorStudio/releases/download/director-workbench-0.2.4/com.cinematic.director-0.2.4.tgz)

- **从环境原画搭景。** 在「地图 → 场景」添加一张透视原画，点「从这张图搭白模」，在原图拖地平线和已知长度，再勾出建筑的边。点「查看舞台」可从导演机位绕看，也可将体块换成登记的模型。《山居搭景》量到屋脊，《市场透视》给被挡住的木架指定了厚度。[两幅原画的窗口实录、工程和署名](Examples/Verification/SingleViewArt/README.md) · [几何真值与输入扰动实验](Examples/Verification/SingleViewBlocks/Geometry/README.md)
- **在原速播放中调演员的脚步。** 在「演员 → 步态与步幅」切换支撑脚固定，倒带后看上坡和折返。Einar 的滑移明显减小，另一副骑士骨架在部分步段仍会露出滑动。开关按演员保存。[两种骨架的完整对照和逐帧数据](Examples/Verification/FootPlants/README.md)
- **在群戏里改招。** 打开《六人群戏》，选第一招，缩小作用半径，再播放。演员的位置和跟拍机位沿用工程设置。两份工程只有标题和技能半径不同，第一招由三人受击变为一人，第二招仍命中两人。[改前改后两条完整原速对照](Examples/Verification/EnsembleEdits/Comparison.mp4) · [可继续编辑的工程与受击记录](Examples/Verification/EnsembleEdits/README.md)
- **从同一条时间线出片。** 在「镜头 → HDRP 路径追踪出片」试拍当前帧，或为整段选择每帧采样数。任务保存独立作品快照，工作台可继续改戏。可查看整段和 4K 单帧各自的尺寸、采样与耗时。[从完整发行包实拍](Examples/Verification/FilmClient/README.md) · [电影材质、显卡要求及输出格式](Tools/FilmWorker/README.md) · [多人排演的原速验收](FILM_REVIEW.md) · [手部接触](CONTACTS.md) · [地编与灯光研究](REFERENCE.md)

- 《伊什塔尔城原画》收入动画《Sintel》的两幅环境设定。主视图上可以看人物和远处高台，换到狭巷图可以重选迎光墙面与檐下的颜色、逐盏改灯。工程从普通工作台导图并保存。[原画、工作台和署名](Examples/Ishtar/ARTWORK.md)
- 《双图地标》在两张不同机位的参考中标了同一根柱子的底部和顶端。在「地图 → 场景 → 两图定位」量两点距离，或在地标下方放置摆件。导演能看到标点偏移带来的像素误差。[练习工程](Examples/Verification/ReferenceLandmarks/双图地标.director.json) · [实操与独立量测](Tools/VerifyReferenceLandmarks/README.md)
- 《石坡升高》和《池畔下挖》分别用套索和矩形改地面。能从图层更改升降米数、沿当前路径复走或撤销。第二个工程同时经过池边和路肩。[两份作品与圈内外的测量](Examples/Verification/MapRelief/README.md)
- 《坡道落脚排演》可为选中的演员启用地面适配和停步朝向。全程 97 帧复测中，Einar 最深穿地由 9.12 厘米降至 0.12 厘米。折返时仍可看到水平滑脚。[完整双机位 24 fps 对照](Examples/Verification/Footing/Footing-24fps.mp4) · [可编辑工程与实测](Examples/Verification/Footing/README.md)

在「地图 → 场景」选自己的俯视图，展开「图幅与标尺」。可直接填写图像长边米数，也可在图中点两个位置，用实际距离定尺。点舞台平面图放置图心，确认视口黄框，再按「用这张图生成地形」。换一张图时，框外仍露出原先的地表，作者另画的道路和高地可以继续调整。打开旧工程会保留它排演时的比例。[两种图幅与旧工程的实测](Tools/VerifyMapFootprint/README.md)

- 《上坡转身》从空场排了两名不同骨架的演员。选 Einar，进「演员 → 步态与步幅」看他上坡时怎样换动作，再指定最后一段怎么走。选骑士可以测左右鞋的步幅，在同一个镜头看改前和改后的完整步频。[操作与三段原速回放](Examples/Verification/GaitAuthoring/README.md) · [资产登记与 SDK](GAITS.md)
- 《岸边扶臂》在 2.40 秒处让手掌跟住另一演员的护臂。从「演员 → 手脚接触」可以换手、换表面、缩短扶住对方的时间，或指定碰到对方才播放反应。[工程](Examples/ForearmContact.director.json) · [客户端生成的 1080p MP4](Examples/ForearmContact.mp4)
- 《两种骨架的接触》让 Einar 触到骑士头盔，再让骑士走开。前后机位可以分别观察掌垫、手指、头盔边缘及松手。[工程](Examples/TwoRigContact.director.json) · [正面](Examples/ContactFront.mp4) · [反面](Examples/ContactReverse.mp4)

- 《六人群戏》由三个对戏组合构成。一位演员的波环先后传到三人。试着挪开其中一人，再播放同一段，检查受击时刻。[工程](Examples/EnsembleSix.director.json) · [7.54 秒原速回放](Examples/EnsembleSix.mp4)
- 《双池步道》从一张有两个水池的俯视稿起步。打开「地图 → 场景 → 图幅与标尺」可看到原图两点之间标定的 10 米；换到「画路线」能查看沿岸路线，并让 Einar 去程、回程各走一次。[图幅与操作实录](MAP_SCALE.md)
- 《潮岸交锋-海风》保留了五个跟拍关键帧。打开「灯光 → 天空与远景」换天空，或在「地图 → 改地形」用米调整路肩。[工程](Examples/TideCoast.director.json) · [13.04 秒原速回放](Examples/TideCoast.mp4)
- 《受击排演》包含三次施放。打开「技能 → 对手受击」，把第一招从侧身轻击改为后撤，再改变权重和收回时间。发布包自带初始版，附加工程保存了同一轮修改，两个文件只差六项受击参数。[随包初始工程](Examples/ReactionRehearsal.director.json) · [编辑后的对照工程](Examples/EditableReactions.director.json)

随包的《Spring》山居练习保留了 David Revoy 绘制的整幅日间概念原画、可编辑标记和空白舞台。在「地图 → 场景 → 多视图参考板」选「左右对照」，拖动分界观察山脊与屋顶。打开「灯光 → 参考图与 AI 布光」，也能一边看画一边更改灯光。可以给自己的室内或室外作品导入多张参考图。[山居工程](Examples/Spring/SpringEnvironment.director.json) · [原画、署名与许可](Examples/Spring/ARTWORK.md) · [从环境原画搭景的研究](REFERENCE.md#从画师的工作顺序设计地编)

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

0.2.4 的可安装 SDK 在两个独立的 Unity 6000.2.6f2 工程中，从同一 TGZ 构建普通 Windows Player 并打开双人排演。其中一份宿主保留了自己的相机和物理物体。[两个宿主的安装和运行回执](Examples/Verification/SDK-0.2.4.json)

0.2.3 在同一台 Windows 机器上，用两个独立的 Unity 6000.2.6f2 宿主工程安装同一份 UPM 压缩包，一份为空场，另一份已有相机与碰撞体。两边都从 Windows Player 打开《岸边扶臂》。在第二份工程中，关闭工作台后原相机恢复了剔除掩码，射线仍能命中宿主的物体。表演、圈改、双图定位和原画取色另从玩家窗口操作。[两个宿主的逐项回执](Examples/Verification/Footing/installation.json)

0.2.2 在空白 Unity 工程和已有相机、碰撞物体的独立工程中，均从发布的 TGZ 安装、构建 Windows Player，再重开双人接触排演。另以同一批旧工程在 0.2.1 和 0.2.2 上逐帧比较演员根、踝骨和蒙皮的位置。原画与灯光对照也通过普通窗口复查。[双宿主回执](Examples/Verification/GaitAuthoring/installation.json) · [三份旧作正播与倒带](Tools/VerifyGaitCompatibility/README.md) · [原画与灯光的实机窗口](Examples/Verification/ReferenceWipe/README.md)

仓库另有一个使用真实 Einar 蒙皮的 HDRP 17.2 独立实验。镜头完整拍下抬腿到收腿，按 24 fps 回放。可以比较第 0、13、26 帧的光追轮廓和同一姿态冻结后的几何，并查看倒带重拍结果。0.2.3 下载包使用 Built-in 渲染器。电影路径追踪出片、折返时的水平锁脚，以及多角色表演的连续镜头质量仍在验证。[27 帧原速动作](Examples/Verification/SkinnedFilm/Einar-Sweep.mp4) · [蒙皮、材质与实测条件](Tools/VerifySkinnedFilm/README.md)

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
