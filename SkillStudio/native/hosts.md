# 宿主创作与运行时验证

## 从引擎进入工作台

先在 SkillStudio 目录安装依赖并构建，运行 `node server/start.mjs`。默认只监听本机 48937。端口如有调整，让编辑器与服务继承同一个 SKILL_PORT。两个宿主传输 UTF-8 的 `skillstudio/project@1`。可以直接使用 .skillproject 中的 JSON 或解开 .skillpack 取 project.json。菜单文件选择器使用 .json。

- Unity 复制 [运行时](../adapters/Unity/README.md) 及 SkillWorkbench.cs、Editor/SkillMenu.cs。打开 Tools → SkillStudio → New project 或 Edit project JSON。无需菜单时调用 `await SkillWorkbench.EditAsync(json, token)`，用结果创建新的 SkillRuntime。测试用的 SkillProbe.cs 可省略。
- UE 通过 [示例模块](../adapters/Unreal/README.md) 的 Tools → SkillStudio 创建或打开作品。把 SkillWorkbench.h/.cpp 放入自己的模块时需加 HTTP、Json 依赖。FSkillWorkbench::Edit 是阻塞接口，按 SkillMenu.cpp 的方式交给独立线程执行，结果回主线程处理。接入自有项目时保留已有的主模块注册。

宿主向本机服务创建会话。入口验证返回的 UUID 和本机地址，再打开系统浏览器。每 750 毫秒检查一次结果。网页确认回传后，宿主收到完整工程，释放会话并打开另存对话框。两个菜单都有取消会话命令。读取失败或取消不写原工程。发布的原生应用可只携带已校验的技能与内核，不需要模型或编辑器服务。

## 复测

使用已编译的 x64 动态库和 Windows 本机安装的编辑器。在 SkillStudio 目录执行 PowerShell 7 命令，输出路径必须尚不存在。省略不需要的宿主参数即可单独测试另一端。脚本新建隔离工程，UE 采用独立磁盘缓存，不启动本机 Zen 服务。

```powershell
$review = Join-Path $env:TEMP ('SkillReview-' + [guid]::NewGuid().ToString('N'))
$unity = 'D:/ProgramFiles/Unity6.2/Editor/Unity.exe'
$ue = 'D:/Epic Games/UE_5.8/Engine'
$dll = 'native/build/Release/SkillRuntime.dll'
./tests/runtime-hosts.ps1 -Output $review -Unity $unity -Dll $dll -UnrealEngine $ue
node tools/build.mjs --service
$env:SKILL_PORT = '48944'
node tests/hosts-bridge.mjs "$review-bridge" -Unity $unity -Dll $dll -UnrealEngine $ue
```

第一轮从相同的 project.json 开始。第二轮启动本机服务，由真实 Unity 批处理、UE Commandlet 各自发起单发无状态的编辑。自动测试把打开浏览器替换为接收本机会话 URL，程序模拟网页回传四发两层冻结版。逐项对比宿主收到的 JSON，再检查服务已释放该会话。此测试不覆盖菜单点击或实际浏览器的视觉验收。

## 2026-12-12 实测

WASM、Unity 6000.2.6f2 的 C# P/Invoke 和 UE 5.8.1 的 C++ Commandlet 均使用 30 fps，从第 0 帧到第 90 帧采样。正式采样前，在第三发离手时单独传入另一挂点，核对弹体确实出现在给定的三维位置。四次接触中两次免疫。首个移动对象在第 36 至 59 帧冻结，Z 保持在 1.79687085 米，速度为零。第 60 帧位置 1.82 米，恢复为每秒 0.8 米。

| 数据 | Unity | Unreal |
|---|---|---|
| 接口回传与释放 | 通过 | 通过 |
| 逐帧数值与 WASM 的最大绝对差 | 1.164 × 10⁻⁷ | 4.879 × 10⁻¹¹ |
| 输出目录下的日志与逐帧数据 | Unity/unity.log、Unity/unity.csv | Unreal/unreal.log、Unreal/unreal.csv |

wasm.csv 和两个宿主的 CSV 都无表头。16 列依次为帧、活弹数、尾迹数、接触数、免疫数、状态数、总层数、生效数、首枚活弹的 X/Y/Z、初次接触秒、首个状态结束秒、移动角色 Z、Z 速度、累计路程。首个状态或活弹不存在时相应字段为零。比较容差 10⁻⁶。以上在无图形模式完成，结果只证明数据路径和动态求值。

## 复核画面

使用[三维特效逐帧交换](../adapters/geometry/README.md)单独对照 WebGL、Unity 与 UE 的实绘结果。该测试把选定角色和路径的几何缓存传给两个宿主。游戏运行时如需根据新的目标和走位即时重算画面，仍需宿主把上述实时求值结果接入自己的图形系统。
