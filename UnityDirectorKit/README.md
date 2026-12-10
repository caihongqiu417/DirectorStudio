# Unity 导演工作台

玩家在独立 Windows 客户端编辑地形、参考图、演员走位、技能、镜头和灯光，并保存为可重开的 `.director.json` 工程。这个目录提供制作客户端的 UPM 包。运行已构建的 Win64 客户端时，玩家无需安装 Unity。

## 直接试用

下载并解压 [Windows 客户端](Downloads/导演工作台-Windows.zip)，双击包中的启动脚本。在作品列表打开《潮岸交锋》，播放完整片段，然后试着把一名演员的终点挪远，或在镜头页只勾选其中一个人。两名演员各有三处走位，五个镜头关键帧按演员编号跟拍，施放时刻、范围与色彩都能继续改。[可单独下载的工程](Examples/潮岸交锋.director.json) · [13 秒原速试拍](Examples/TideRehearsal.mp4) · [参考方法与已知画质范围](REFERENCE.md)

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

以下命令使用独立宿主构建测试 Player。同机位演员取景与技能测试会重新打开保存的作品。技能测试另需 Pillow 和可在终端调用的 FFmpeg。

```powershell
python Tools/VerifyShotSubjects/verify.py --editor "$unity" --host "$env:TEMP\director-subjects-test"
python Tools/VerifyFocal/verify.py --editor "$unity" --out "$env:TEMP\director-lens-test"
python Tools/VerifySkillContacts/verify.py --editor "$unity" --out "$env:TEMP\director-skills-test"
```

验证演员在台地、路面与桥上的支撑时，将 `Tools/VerifyCastGround/CastGroundCheck.cs.txt` 复制到一个空测试宿主的 `Assets/CastGroundCheck.cs`，按前述方法为该宿主构建。运行客户端时增加 `-audit-cast-ground <空结果目录>`。它将写入两个可编辑工程、逐帧 CSV 与 PhysX 回执。双向试走另用 `Tools/VerifyMapWalk/WalkPlayerAudit.cs.txt`，复制为 `Assets/WalkPlayerAudit.cs` 后以 `-audit-map-walk <空结果目录>` 运行。

## 素材署名及许可

模型、动作、贴图、地图参考图的具体来源与许可见[素材清单](ThirdParty/ASSETS.md)。Blender Studio 的 Einar 使用 CC BY 4.0，随作品再分发时请保留作者署名、来源、许可和改动说明。[Einar 原署名](Packages/com.cinematic.director/Runtime/Resources/CinematicGuest/Einar-Credits.txt)
