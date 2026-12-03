# 导演片场

导演片场是一个独立 Windows x64 剧情编辑器。玩家在同一个客户端摆演员和道具、排时间线、录入表情和对白、试机位与画风，输出视频、静帧或能继续修改的作品包。

![同一表演帧的五个实际摄影机角度](Tools/Guide/figures/auditions.jpg)

## 打开工作台

完整解压发行包，启动 `DirectorStudio.exe`。从「排第一场戏」开始，或打开自带示例。「从示例开始」会建立可另存的作品。照片、录音和模型在编辑器内导入。作品文件使用 `.director`，跨机器传递用「打包可编辑作品」导出标准 ZIP 格式 `.directorpack`。

[带实拍的玩家上手手册](Tools/Guide/玩家上手手册.pdf) · [各面板与导出说明](Tools/片场入门.txt)

在「数字艺术 → 海上纸灯 · 错峰排演」中，先拖过第一盏灯的两个位置键，再生成五盏相隔六帧起势的纸灯。每盏都能单独改时间、弧线和材质，作品包只需一份模型。试自己的道具时，导入模型，选「成组排演 · 错峰运动」。纸灯的几何、绢纸花纹与内嵌贴图由[原创制作脚本](Tools/lantern_ensemble.py)生成。

双人戏可从「粘贴双人对白本」逐行读台词、预排说话者和停顿，写入后再逐句录音。在「姿势 → 在视口摆手腕」用镜头平面内的拖动和深度按钮调整肩、肘，确认后得到可继续编辑的姿势键。要看灯形对眼神光的影响，打开「数字艺术 → 人像柔光箱 · 横竖对照」，比较同一演员在两组灯面方向下的路径追踪校样。

## 实现与复测

宿主采用 Unity 6000.2.6f2。时间线、模型映射、取景、模块拼装、可塑地形、路径规划和编辑界面均在 Player 中运行。最终画质使用项目的 GPU 路径追踪和线性 HDR 去噪，静帧与动画读取同一份场景状态。开发时在项目根目录运行 `./Tools/Build.ps1`，程序写入 `Build/Windows`。素材与原生二进制使用 Git LFS，首次检出需取回实际内容。

从客户端入口复测一次路径、布料或表情后，可对照 [路线验证](Native/Route)、[表面接点](Tools/Verification/InstanceSockets)、[关节驱动修形](Tools/Verification/JointShapes) 和 [冷缓存作品包往返](Tools/Verification/WorkPackage)。随包资源的来源与许可存放在 [Licenses](Assets/StreamingAssets/Licenses)。光照、材质和成片效果取决于素材实际具有的贴图、骨骼、形态键及镜头布置。

06 的回归覆盖[对白本](Tools/Verification/DialogueScript)、[腕点拖动](Tools/Verification/Wrist)、[弧形道具阵列](Tools/Verification/Ensemble/verify_ensemble.py)和[海面天气](Tools/Verification/Sea)。海湾沿用场次的风力关键帧，在视口、路径追踪和快门采样中读取同一个波相。
