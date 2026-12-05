# 潮台 · 雨后对演

在 Windows 客户端打开「潮台 · 雨后对演」练习作品。全场长 600 帧，24 帧/秒。先在时间线播放，再把第 334 帧后的 Sintel 路点拖回原地，查看同一技能是否击中她。把一个箱子放在发射者与接收者之间，可以让接触发生在箱面。调整站位、镜头和动作后，可把结果另存为作品包。

## 雨后台阶

![第 80 帧，Einar 登上最后一级木阶](上阶-实机.png)

第 80 帧为 31 毫米移动机位。四级木阶分别高出起点 0.11、0.22、0.33、0.44 米。Einar 所有路点的垂直偏移均为零，脚和根节点读取模块的实际表面。第 95 帧根节点为 0.44 米，左右踝关节高约 0.60 和 0.53 米。踝关节位于靴内，单独的踏面回归还会量蒙皮鞋底。

## 两人近身与落水

![第 220 帧，Sintel 上步，Einar 抬左臂抵挡](迎手-实机.png)

第 220 帧为 46 毫米机位。Sintel 和 Einar 的腕骨中心相距约 0.19 米。这个距离包含握拳、护臂和关节中心到皮肤的距离，接触判定使用关节碰撞代理。演员的真实蒙皮仍需从其他角度审片，尤其是前臂转动和指尖。两人各自的身体动作、手部目标、表情和视线可分别改动。

![第 513 帧，镜头从技能飞行方向转入水面，接触后第四帧](落潮-实机.png)

第 513 帧为 38 毫米机位。此镜的焦点距离在第 477 至 515 帧间从 1.25 米变为 2.30 米。海面位于世界高度 −0.64 米，接触点贴在水面，飞行碰撞球的中心高出 0.12 米。水花与涟漪由接触结果、粒子数量、发射速度及重力求出。当前画面能看出涟漪和短促飞沫，海面大幅形变和体积浪花仍需制作。

三张图均由同一 Windows 客户端的路径追踪器渲染，960 × 540、32 样本/像素、4 次反弹上限、f/4.5。三张静帧用来复查几何、照明与对焦。25 秒连续视频另走客户端常规渲染导出，分辨率和帧率分别为 960 × 540 和 24 fps。场景角色取自 Blender 的开放电影。旅行装 Sintel 的头发、角膜和皮肤与电影原版的着色仍有差别。当前晴暗变化、受击动作衔接和舞台环境的细节，也有逐镜提升空间。

## 复演

在本仓库根目录运行。验证程序使用本机已生成的 Windows Player 并编译当前 C# 源码到临时副本。需要 Unity 6.2 的 Roslyn、Blender 选角练习包以及片库的动捕原件。

```powershell
python -X utf8 Tools/Verification/CombatStage/rehearse.py --walk-surface --render
python -X utf8 Tools/Verification/CombatStage/rehearse.py
```

第一条命令产生按模型踏面走位的工程，在 `Evidence/CombatStage/踏面版` 写出作品包、运动视频、三张路径追踪静帧和 `事件.json`。第二条保留同一套机位和人工填写高程的对照工程。命中时间来自回放。此次第 147 帧击中 Sintel，第 220 帧被 Einar 格挡，第 380 帧擦过，第 509 帧击中海面。保持接收者原地站立会使擦过变成命中，挡板会截住第一招，删掉技能后查询随之消失。回放、后退再前进的接触坐标和事件帧一致。

源角色、迁移后的 11 个 BVH、7 个镜头、4 条技能及原件署名都随作品包保存。Sintel 使用 Blender Foundation 的 CC BY 3.0 旅行装，Einar 使用 Blender Studio 的 CC BY 4.0 绑定。步态使用 CMU Motion Capture 数据和 EntVista 的 BVH 转换。技能动作来自 Kay Lousberg 的 CC0 KayKit Adventurers。[Sintel](https://durian.blender.org/sharing/) · [Einar](https://studio.blender.org/characters/einar/v1/) · [CMU Motion Capture](https://mocap.cs.cmu.edu/) · [KayKit](https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0)
