# 在两个独立 Windows 宿主复查手脚接触

在 `UnityDirectorKit` 根目录运行以下命令。需要 Unity 6000.2.6f2、Python、Pillow、pywin32，以及 PATH 中的 `ffmpeg`、`ffprobe` 和 `ffplay`。`--workspace` 指向两个测试宿主和原始帧的输出位置。

```powershell
python Tools/VerifyLimbContacts/verify.py --unity D:/ProgramFiles/Unity6.2/Editor/Unity.exe --workspace C:/DirectorLimbQA
```

`verify.py` 调用正式客户端使用的 `Tools/build_client.py`，分别在 A、B 中安装同一份 UPM 包，生成两个实际 Win64 Player。宿主 A 在独立作品里摆入 Einar 和 Knight，导演在骑士头部选一个表面点，限时让 Einar 的右手靠近这个点。两人最初在手臂可达范围内，骑士随后走开。程序通过 `DirectorWorkbench.SaveProject` 写回作品，B 从新进程通过 `OpenProject` 读取。示例由公开 SDK 入口作成，普通窗口的手工创作另验。

`LimbProbe.cs.txt` 中的 `Row` 会临时禁用当前演员的约束，在相同时间采样原表演和技能动作，再从完整工作台采真姿势，比较蒙皮骨骼的局部缩放和父子关节间距。`VerifyTriangle` 重新烘出目标演员的此帧网格，按作品中的三角形索引及重心权重计算一个世界点，与 Runtime 回执对照。这个数值只衡量一个掌垫或鞋底锚点与一个目标点的距离。看手指有没有伸进盔甲、前臂是否被身子挡住，要回到另一侧的连续影片。

`IndependentCases` 在两套骨架上分别试左手、右手、左脚、右脚，移开道具并恢复，再在前臂和目标之间摆一只带 BoxCollider 的窄箱，分别开关「遇到布景停下」并把箱子挪走。`Film` 通过两个镜头按作品时间逐帧录取 RenderTexture。在 24 帧每秒的作品中，0 到 3 秒共 73 个采样时刻，首尾帧都保留。源动作的播放速度通过 `Tools/MotionReview/playback.py` 实际启动 ffplay 以 1 倍速完整播放，再按时间找问题。逐帧预演与原速回看的做法参照 [Autodesk Maya 的 Playblast](https://help.autodesk.com/cloudhelp/2022/ENU/Maya-Animation/files/GUID-1C6EDC8D-DA67-490E-81F1-1205336DEBD9.htm)。

`RigSurvey.cs.txt` 可用 `Director.exe -batchmode -force-d3d11 -measure-limbs <输出 JSON>` 单独运行。它读取两个实际实例的蒙皮、关节和附属装备，记录当前动画姿势。`visibleHeight` 包含装备，比较骨架比例应读关节间距。[骨架实测](../../Examples/Verification/rig-sizes.json)
