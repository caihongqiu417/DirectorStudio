# Windows 独立客户端的路径追踪实验

Unity 6000.2.6f2、HDRP 17.2.0、Direct3D 12。场景使用 Unity 原语、HDRP/Lit 和固定曝光，每次读取 384 × 216 像素。摄像机看到红墙、金属球、运动的蓝球和透明折射球。冻结的导演工作台 0.2.1 仍使用 Built-in；此目录的试验单独构建。

| 检查 | 普通 Windows Player 的结果 |
| --- | --- |
| 设备 | RTX 5070 Ti Laptop，驱动 32.0.16.1656。Unity 报告显存 11,944 MiB、支持 ray tracing shaders，单独的系统 OPTIONS5 查询返回 DXR Tier 1.2 |
| 同机位静帧 | 每相机累积轮数依次为 0、1 和 32。金属球上出现红墙倒影，墙地交界处的颜色随间接光变化 |
| 取样噪声 | 在 32 次采样图里按梯度和亮度阈值找到的 405 个平滑图块中，RGB8 高频残差的中位数从 73.92 降到 1.60 |
| 动态输出 | 24 fps 共 24 帧，每帧实际从 1 累积到 8，再推进作品时刻。运动四分之一周期后，与开头的平均通道差为 8.98/255。回到初始姿态重拍，RGB 逐像素相同 |
| 透明材质 | 保持 32 次采样和原机位，关闭折射率 1.46 的 HDRP/Lit 透明球。4.01% 的像素至少有一个通道变化超过 8/255。这个对照只验证这一件材质 |

[同机位对照图](../../Examples/Verification/FilmLighting/Compare.jpg) · [一秒原速片段](../../Examples/Verification/FilmLighting/Motion24.mp4) · [独立客户端回执](../../Examples/Verification/FilmLighting/probe.json) · [像素统计](../../Examples/Verification/FilmLighting/pixels.json)

## 复测

需要 Windows x64、Unity 6000.2.6f2 的 Windows 构建支持、能运行 DXR 的显卡、Python、NumPy、Pillow，以及位于 PATH 的 FFmpeg。脚本在指定的临时工程中启用 HDRP。包导入、首次着色器编译和输出都在该宿主中完成。渲染器会运行一个正常的窗口；需要在独立 Windows 桌面运行时，安装 pywin32 并添加 `--private-desktop`。

从 `UnityDirectorKit` 目录执行：

```powershell
python Tools/VerifyFilmLighting/verify.py --host <临时宿主目录> --editor <Unity.exe>
```

重复使用已经构建好的 Player 时传 `--skip-build`。打开宿主的 `Out/Player/Evidence` 查看所有原始 PNG、MP4 和 JSON。普通窗口在本机两次运行得到了相同的像素统计。单独用 `-batchmode` 启动本机的渲染 Player 时，没有创建实际绘制的 HDRP，在这里作为失败样本。

## 求值条件

每个作品帧显式更新物体位置并重置当前摄像机的累积历史。快门时间跨度为零，采样期间姿态固定。程序调用 HDRP 的 BeginRecording、PrepareNewSubFrame 和 IsFrameCompleted，并在结束摄像机绘制后读取该版本 HDRP 内部的实际累积轮数。这个内部字段仅供试验复核，不能用来统计 GPU 的 DispatchRays 指令。每次出片都从独立客户端的 RenderTexture 读回，再比较图像。[Unity 多帧录制示例](https://docs.unity3d.com/Packages/com.unity.render-pipelines.high-definition@17.2/manual/rendering-combine-animation-sequences-in-script.html) · [累积实现](https://github.com/Unity-Technologies/Graphics/blob/59ebf6c05c1eefd11c9532b280e2cb32a9b2d5bd/Packages/com.unity.render-pipelines.high-definition/Runtime/RenderPipeline/Accumulation/SubFrameManager.cs)

现有角色和技能导入正式出片链路时还需逐种材质验收。HDRP 17.2 列出的限制包括 Water、局部体积雾、部分 Eye/Hair 材质以及顶点风摆。VFX Graph 文档列出了四边形、三角形及八边形粒子参与部分光追效果的条件，本实验未运行 VFX Graph、角色、粒子或带快门运动模糊的镜头。[HDRP 17.2 路径追踪限制](https://docs.unity3d.com/Packages/com.unity.render-pipelines.high-definition@17.2/manual/path-tracing-limitations.html) · [VFX Graph 光追输出](https://docs.unity3d.com/Packages/com.unity.visualeffectgraph@17.2/manual/whats-new-15.html)
