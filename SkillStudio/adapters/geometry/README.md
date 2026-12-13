# 三维特效逐帧交换

这里验证的是**离线编译三维几何，再由宿主渲染**。技能参数、目标、碰撞、控制和挂点仍以原工程和 [运行内核](../../native/README.md) 为准。缓存不包含人物、场景、声音、镜头后处理或游戏逻辑。换位、换角色或改参数后需要重新导出。

## 导出

[exportGeometry](export.ts) 在 Node 中调用同一份 WASM、Effects.sample 和图形批次，按作品帧率生成序列。参数依次为已解析的工程对象、尚不存在的输出目录、从零开始的技能下标和可选的逐发世界挂点数组。实际角色接入应采样骨骼。没有传入挂点时，例程使用首位演员脚底上方 75% 身高的固定参考点。竖直胶囊、目标速度和控制照常参与求值。

目录含可再编辑的 project.json、带机位和各帧三角形数量的 geometry.json、逐帧网格 geometry.bin。缓存用小端字节。开头是 ASCII 的 SG01、四个 32 位整数（帧数、帧率、宽、高）和五个 32 位浮点数（中心点 XYZ、正交视野宽度米、俯角度）。每帧依次记录不透明面、透明飘带和加色粒子。每段先写顶点数与索引数，再写顶点和三角形索引。顶点由三个 32 位米制坐标及 RGBA 四字节组成，索引为零起点的 32 位整数。

宿主用顶点色近似网页片元材质。导出器从每一批几何的着色器读取生效的主色与边缘色，保留起势、轨迹、命中阶段的独立色。原三角形内部细分细脉和光带，粒子四边形转为面向参考机位的径向三角扇。主体和轨迹保留 3D 深度。换机位时粒子朝向、切面反射和光晕会偏离原作。未把网页截图作为材质。

## 宿主使用

- Unity 将 [SkillMeshClip.cs](Unity/SkillMeshClip.cs) 和 [SkillMesh.shader](Unity/SkillMesh.shader) 放入工程，给每个绘制层准备一个 Mesh。按缓存帧率调用 Advance。材质混合和正交机位设置见 [Capture.cs](Unity/Editor/Capture.cs)。可按 [Unity 顶点缓冲接口](https://docs.unity3d.com/6000.0/Documentation/ScriptReference/Mesh.SetVertexBufferData.html) 进一步复用上传内存。
- UE 启用 ProceduralMeshComponent 模块，用 [FSkillMeshClip](Unreal/SkillMeshClip.h) 打开缓存并逐帧调用 Advance。三个材质应为双面、不受光，顶点色 RGB 接自发光，两个透明材质的 Alpha 接不透明度。示例 [Commandlet](Unreal/SkillVisualCommandlet.cpp) 在编辑器中临时生成这些材质。运行时接入要携带已编译的材质。大量实时冲击粒子的扩展可参考 [Epic Niagara 数据通道](https://dev.epicgames.com/documentation/en-us/unreal-engine/niagara-data-channels-overview)。

## 比较同一帧段

在 SkillStudio 目录运行。第一次 UE 运行会在隔离目录生成本地着色器缓存，需要留足时间和磁盘。准备 Chrome、FFmpeg、Node 依赖、Unity 及 UE 的 Windows C++ 工具链。脚本依次渲染网页、Unity、UE，每组生成 960 × 540 原始 RGB 帧、视频和 comparison.json。比较入口需要新目录。测试输入应至少有一个可见技能。

```powershell
$review = Join-Path $env:TEMP ('SkillVisual-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $review | Out-Null
node --import tsx tests/hosts-visual.ts adapters/geometry/butterfly.skillproject $review
node tests/hosts-reference.mjs $review
./tests/hosts-visual.ps1 -Output "$review-engines" -Geometry $review -Unity D:/ProgramFiles/Unity6.2/Editor/Unity.exe -UnrealEngine 'D:/Epic Games/UE_5.8/Engine'
node tests/hosts-compare.mjs $review
```

第一组保留输入，第二组只替换主体为五瓣双层的螺旋造型。WebGL 使用原始特效着色器，两个宿主使用同一批缓存。对照用同一标准挂点、正交镜头、时间点、分辨率和纯黑背景。每个像素取 RGB 三通道最大值大于 24 作为可见区域，按所有帧的交集与并集累计值计算 IoU。在两端可见区域的并集中另计 8 位颜色的平均通道绝对误差。几何重合与颜色接近是两个不同的指标。

## 2026-12-12 实测

输入为[可编辑的冰蝶工程](butterfly.skillproject)。每组 178 帧，30 fps，采样从第 0 帧到第 177 帧。使用 NVIDIA GeForce RTX 5070 Ti Laptop GPU，Chrome WebGL、Unity 6000.2.6f2 和 UE 5.8.1 使用 D3D11。每组的 comparison.mp4 从上至下依次是工作台着色器、Unity、UE。每格 960 × 540。下表每格为可见区域 IoU 和平均通道误差，误差以 255 为满值。

| 造型 | WebGL 与 Unity | WebGL 与 UE | Unity 与 UE |
|---|---|---|---|
| 冰蝶 | 0.9170 / 31.16 | 0.9259 / 29.11 | 0.9840 / 4.72 |
| 螺旋花瓣 | 0.9224 / 30.20 | 0.9309 / 28.15 | 0.9849 / 4.47 |

两端的顶点着色近似在翼面亮度、光带边缘和光晕上有明显色差。以上数据不包含人物、地面及其相互遮挡，也不代表游戏中每帧的实时渲染性能。

## UE 黑场排查

在上述 PowerShell 脚本的调用中加 `-RenderDocDirectory 'C:/Tools/RenderDoc' -CaptureFrame 42`，将目录换为本机含 renderdoc.dll 的路径，每个测试组将生成 capture_42.rdc。使用 RenderDoc MCP 打开文件，以绘制索引数量和像素历史定位事件。不同录制的事件编号可能变化。

复查时把冰蝶第 42 帧单独送入 UE。最初命令行宿主等待了全局编译队列，三个临时材质自己的缓存请求仍未完成。D3D11 有 9 次绘制，事件 680 的 SceneColor 三个通道最大值均为零，坐标 (251,267) 的翼面被背面剔除。让每个材质同步完成资源编译，再检查着色器可用性，复拍同帧。此时共 11 次绘制，事件 676 通过深度测试，像素值约 (0.322,0.636,0.732)。事件 1010 和 1031 分别提交飘带的 16,128 个索引及粒子的 4,428 个索引。粒子处 (265,249) 在事件 1031 和最终拷贝 1062 的值均约 (0.682,0.736,0.632)。随后核对完整 178 帧。命令行测试现在遇到全黑输出会报错。
