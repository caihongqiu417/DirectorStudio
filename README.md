# 导演片场

导演片场是一个独立 Windows x64 剧情编辑器。玩家在同一个客户端摆演员和道具、排时间线、录入表情和对白、试机位与画风，输出视频、静帧或能继续修改的作品包。

![同一表演帧的五个实际摄影机角度](Tools/Guide/figures/auditions.jpg)

## 打开工作台

完整解压发行包，启动 `DirectorStudio.exe`。从「排第一场戏」开始，或打开自带示例。「从示例开始」会建立可另存的作品。照片、录音和模型在编辑器内导入。作品文件使用 `.director`，跨机器传递用「打包可编辑作品」导出标准 ZIP 格式 `.directorpack`。

[带实拍的玩家上手手册](Tools/Guide/玩家上手手册.pdf) · [各面板与导出说明](Tools/片场入门.txt)

## 实现与复测

宿主采用 Unity 6000.2.6f2。时间线、模型映射、取景、模块拼装、可塑地形、路径规划和编辑界面均在 Player 中运行。最终画质使用项目的 GPU 路径追踪和线性 HDR 去噪，静帧与动画读取同一份场景状态。开发时在项目根目录运行 `./Tools/Build.ps1`，程序写入 `Build/Windows`。素材与原生二进制使用 Git LFS，首次检出需取回实际内容。

从客户端入口复测一次路径、布料或表情后，可对照 [路线验证](Native/Route)、[表面接点](Tools/Verification/InstanceSockets)、[关节驱动修形](Tools/Verification/JointShapes) 和 [冷缓存作品包往返](Tools/Verification/WorkPackage)。随包资源的来源与许可存放在 [Licenses](Assets/StreamingAssets/Licenses)。光照、材质和成片效果取决于素材实际具有的贴图、骨骼、形态键及镜头布置。
