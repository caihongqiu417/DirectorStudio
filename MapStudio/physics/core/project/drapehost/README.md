# 在独立播放器回读挂布

先看 [可移植挂布编辑和实面测量](../../grade/drape/README.md)。本目录只向专属私有测试目录写入。离线排练确认使用显式模拟标记，不代替创作者确认，不写原作。真实播放器使用本地专用克隆、单进程单核、无图形设备。启动前核对独立目录、程序集摘要和独占使用状态。只读复核已有输出不需要再启动播放器。

从 MapStudio/physics 执行，$root 指向专属证据根 ZaojingReview/CinePhysics-1213/core。

```powershell
node core/project/drapehost/prepare.mjs "$root" study-QEs98q audit-ph7w73p6 study-pK1w12 audit-ox12n9d0 --simulate-confirm
python -B core/project/drapehost/replay.py build-Pwp2aI play-2552dxtt
python -B core/project/drapehost/replay.py verify native-614bhbn3
```

前两步为私有复现入口，重跑要采用新生成的目录。第三步核对已留存的真实结果。工作输入在 grade/drape/rehearsal-Ychnrv，导出在 project/drapehost/build-Pwp2aI，播放器重开另存的四份 directorpack 及逐帧测量在 project/drapehost/native-614bhbn3。run.json 记录返回、逆序、重开、撤销、重做与缓存失效，check.json 保留每帧最近面和区间报警。复测沿用 terrain 的完整导出和 recouplehost 的临时探针装配，只在本进程指定自己的校验回调。

两组各 124 帧的前后版都重开并倒序回到起点，机位相同。实际演员顶点摘要与两份原采样完全一致，所有非目标网格逐点一致，包括木箱、门与六块水面。布面导出对照最大误差 0.00941 毫米。第一条第 34 帧最近 5.610 毫米，第二条第 31 帧最近 6.034 毫米。修改后两组各 123 个帧间线性区间报警均为零。去掉横杆方向的静态位移后，最大形变差分别 280.042 与 226.904 毫米，末帧 0.497 与 0.894 毫米。

这验证了预计算布面经工程往返后的几何。完整求解仍在 SDK 端。没有验证实时求解速度、成片角色服装、材质、照明或遮挡绘制。
