# 可替换的场地、演员与镜头

从同一张原画里，导演可能只想取一束窗光，也可能想把一段阶梯搭成能走的布景。这两种用法应该可以独立选择。工作台保存原图、作者圈选的位置、参考机位、灯和场景物件。米制位置和材质分别可改，原图里没有画清的区域可以留给人设计。

| 创作者的输入 | 当前工作台中的操作 | 阅读与取舍 |
|---|---|---|
| 俯视草图上颜色相近的两块地 | 在图上给不同区域点示例，预览分区再写入地形，可以局部改画。用不同长宽比和颜色的图检查结果 | 将标记作为多个起点，按路径上最大的相邻颜色跳变比较分区。该做法取自图像森林变换的最小最大路径，地表语义由本图的作者决定。[Falcão、Stolfi 与 Lotufo 的论文](https://user.it.uu.se/~filma606/GraphBasedImageProcessing2021/Reading/ImageForestingTransform.pdf) |
| 白天山谷的透视原画、室内的窗光稿，或多个方向的草图 | 将图并列作为参考，选地标、对应机位和落点。平行方向清楚时可以校焦。照明参考可分别框主光与阴影色，采用后仍能改灯 | fSpy 给出用消失点约束相机的方法；同一实景的重叠照片可研究 COLMAP 重建。两位画师分别画的山背面和正面并不天然满足同一相机模型。COLMAP 在这里属于研究候选。[fSpy](https://fspy.io/) · [COLMAP 工作流](https://colmap.github.io/tutorial.html) |
| 更换岛、桥、演员或者挡路的道具 | 走位从现场承重面取高；地形与桥面的支撑同道具遮挡分别取样。技能可设置是否受布景阻挡，以及按整个区域或按扩展的波前起效 | Unity 提供按物理场景查询射线的 API。工作台使用自己排演场的物理场景；测试时交换同一只箱子、挪走演员或拆桥，观察同一技能或走位的结果。[PhysicsScene.Raycast](https://docs.unity3d.com/ScriptReference/PhysicsScene.Raycast.html) |
| 用 38 毫米群像跟两人，分开时仍要保留动作空间 | 勾选演员，在两个时间点记录焦距、方向与画幅占比。两位演员一同挪位后，镜头按本帧的演员位置重新取景 | Cinemachine 的目标组与 Group Framing 把主体和画幅作为输入。这里从演员的实际蒙皮量尺寸，镜头绑定写入可倒带的作品关键帧。Lino 与 Christie 的 Toric Space 则提供下一步双主体画面内拖动的研究依据。[Cinemachine 源码](https://github.com/Unity-Technologies/com.unity.cinemachine/blob/main/com.unity.cinemachine/Runtime/Behaviours/CinemachineTargetGroup.cs) · [Group Framing](https://docs.unity3d.com/Packages/com.unity.cinemachine@3.1/manual/CinemachineGroupFraming.html) · [SIGGRAPH 论文](https://cinematography.inria.fr/files/2015/03/toric-space-tog-final.pdf) |

演员根节点踩上桥面后，脚跟仍可能滑。两个演员都在画幅里时，前排演员仍可能挡住后排的脸。复看时先以作品帧率看完整动作，再循环具体的起脚、触地或受击段，观察人物和道具。当前包的 Windows 输出使用 Unity Built-in 管线，电影级皮肤、布料、路径追踪与高质量多人接触仍需各自的素材、实现和整段复测。[脚部接触与滑步清理研究](https://graphics.cs.wisc.edu/Papers/2002/KSG02/)

## 从一次完整试拍检查制作质量

《潮岸交锋》由导演从空白 Windows 工作台排成，两个角色都使用授权的 Einar 模型。制作时录了 5 个跟拍关键帧。另一个进程打开同一份工程后，重新录制 313 帧，两次输出的平均每通道绝对差为 0.002865 个 8 位色阶。两次图片文件的字节存在差异。这个检查验证同一工程能继续排和拍，手部接触和表演质量仍要在动作中看。[完整原速段落](Examples/TideRehearsal.mp4) · [可编辑工程](Examples/潮岸交锋.director.json)

第 4 秒前后，两人的脚旁能看清道路斜边呈阶梯状。24 米海岛的 64 格分类图每格宽 0.375 米，路与草的原始高度都为零，清楚可见的是材质边缘。两份地图的树也有共同问题。海岛 10 株树高 1.12 至 1.80 米，峡谷 27 株树高 1.08 至 1.81 米，Einar 在本版本测得身高 1.795 米。相机还使用了纯色背景，片中近似这种颜色的像素占每帧画面的 24% 至 38%。下一版可给导演三个独立的操作，用米调整路肩、给不同树种设置真实尺寸、按作品设置天空和远景。换地图和机位后仍要重复看片，桥面支撑和地形碰撞也应复测。[Unity 对植被原型的设置](https://docs.unity3d.com/6000.0/Documentation/Manual/terrain-Trees.html) · [Unity Skybox](https://docs.unity3d.com/6000.0/Documentation/Manual/skyboxes-using.html)
