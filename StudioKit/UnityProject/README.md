# 驿站前的结绳排练

## Windows 离线打开

将 [Open-Unity.cmd](../Open-Unity.cmd) 和 `UnityProject` 目录放在一起，解压到可写位置。双击脚本，或将 2022.3.62f3c1 安装目录下的 `Editor\Unity.exe` 拖到脚本上。也可将 `UNITY_STATION_EDITOR` 设为这个可执行文件的路径。

第一次启动会新建 `Station-Offline` 副本，并从你的 Unity 安装目录引用本机自带的 JSON 组件。脚本以 `-noUpm` 启动，适用于包管理器首次导入报路径错误或没有包缓存的机器。以后的运行使用同一个副本，请继续通过这个脚本打开副本。若要分发源码，使用原始 `UnityProject` 及脚本，保留本地生成的组件在自己的电脑上。

在命令行运行 `Open-Unity.cmd --verify` 可以无窗口复核。在副本的 `StationPlayback.log` 查找 `STATION_PASS`。首次启动时目标目录若已存在且没有完成标记，脚本会停止以免覆盖编辑。

## 用 Unity Hub 打开原工程

Windows x64，Unity **2022.3.62f3c1**，Built-in Render Pipeline。用 Unity Hub 的「添加本地项目」选择包含 Assets、Packages、ProjectSettings 的本目录。首次打开会导入资源，解析 Newtonsoft JSON 3.2.1 和 Unity 内置模块。没有本地包缓存时需要能访问 Unity 包源。播放示例无需 Node.js、外部生成服务和模型。

在菜单选择 **Tools → Director Studio → Run Station**。也可直接打开 [Assets/Station.unity](Assets/Station.unity) 后点 Play。空白场景首次打开时会自动加载示例。场景中的 Director Studio 对象已关联所有数据。进入播放模式后创建地图与角色。

| 操作 | 实际接入范围 |
| --- | --- |
| 绳索与 NPC 回放 | 从 world.json 读取院前石路和驿站，使用基本几何呈现该示例的布局与尺寸，附上 ZaojingItem 身份。NpcPlayer 读取 npc.take.json 的 6 拍事件，按 30 fps 音频时钟播放。samples.json 提供现场物理 SDK 导出的 176 帧轨迹，每帧有两人的 Root、Grip 和 17 个绳结。拖动时间条可逐帧检查，点击按钮从头播放。 |
| 播放原声对白 | NpcPlayer 解码《钟响之后》已有作品中的 24 kHz 单声道 PCM，依次发出对白与动作事件。胶囊只标示站位，宿主自行绑定演员、动作和口型。 |
| 技能原生采样 | 调用 Win64 SkillRuntime.dll 对 impact.json 的第一个技能逐帧取样。显示宿主中三名角色的位置与累计接触数。首个技能两秒内命中一次。完整三段连招与美术效果请在星织中查看。 |

示例使用米、Y 轴向上，转入 Unity 对 X 取反。物理回放读取已计算的轨迹。要重新求解或更换地图时，从仓库 StudioKit 的 example 重新导出相应数据。场景脚本只处理示例中的直路和单栋建筑。完整 GLB 交换清单可通过 Tools → 造境 导入，需要另行安装与编辑器版本兼容的 glTFast 导入器。Tools → SkillStudio 的联机编辑菜单需要另启星织本机服务。这两条可选流程不参与本示例的运行或验收。

## 文件与复测

- [Assets/StationDemo.cs](Assets/StationDemo.cs) 串起四模块。Resources 内样本来自 StudioKit/showcase，impact.skillproject 复制为 impact.json，便于按 TextAsset 导入。
- Assets/Adapters 与 Assets/Editor 中的适配代码来自 MapStudio/adapters/unity、NpcSandbox/adapters/Unity/Runtime、SkillStudio/adapters/Unity。使用直接复制的运行时代码，无需 Unity 6 的 UPM 包或 Cinematic Director。
- Assets/Plugins/x86_64/SkillRuntime.dll 来自 SkillStudio/native，MSVC Release x64，静态链接运行库。其他平台需要另编原生库。
- 选择 Tools → Director Studio → Verify Inputs 检查数据和原生采样。要复验播放流程，关闭该工程，在本目录运行下列 PowerShell 命令，按需修改编辑器路径。批处理脚本完成后自动退出，无需附加 -quit。

~~~powershell
$editor = 'D:/ProgramFiles/UnityHub/UnityEditor2022.3.62f3c1/2022.3.62f3c1/Editor/Unity.exe'
$log = Join-Path $env:TEMP 'station-play.log'
# 部分自动化终端未继承此 Windows 环境变量。仅补齐当前进程，供 Unity 包管理器定位公共配置。
if (-not $env:ALLUSERSPROFILE) { $env:ALLUSERSPROFILE = [Environment]::GetFolderPath('CommonApplicationData') }
$proc = Start-Process -FilePath $editor -ArgumentList @('-batchmode','-nographics','-projectPath',('"'+$PWD.Path+'"'),'-executeMethod','StationPlayback.VerifyPlayback','-logFile',('"'+$log+'"')) -Wait -PassThru -WindowStyle Hidden
Select-String -Path $log -Pattern 'STATION_'
$proc.ExitCode
~~~
