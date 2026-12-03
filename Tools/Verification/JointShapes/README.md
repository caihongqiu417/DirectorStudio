# 屈肘修形与作者形态

打开 JointShapeStudy.director，选「陶塑手臂 → 姿势 → 关节驱动修形」。第 0 帧手臂伸直，第 12 帧屈曲约 32°，第 24 帧约 105°。点击启用开关，或将峰值强度从 0.82 改为 0.46 并应用。时间线、左右拖回和重新打开作品都使用这组设置。

Lewis、Cordner、Fong 在 SIGGRAPH 2000 的论文中将姿势参数映射到物体局部空间的顶点位移，第 3、4 节讨论了散点插值和记录作者形变的方法。Maya Pose Editor 也允许给指定关节姿势关联作者雕出的修正形态，并实时显示权重。片场当前实现选取一个弯曲自由度和一条平滑权重曲线。多姿势多维 RBF、肌肉纤维、碰撞、体积守恒以及在客户端雕出新形态不在此实现中。[论文全文](https://www.cs.toronto.edu/~jacobson/seminar/lewis-et-al-2000.pdf) · [Autodesk 创建关节修形](https://help.autodesk.com/cloudhelp/2022/ENU/Maya-CharacterAnimation/files/GUID-00699C13-8CA1-450C-937D-57C7B3DFD8C6.htm)

演员资产须提供蒙皮骨与源形态。三个源骨点形成两段折线，取两段从近到远的方向夹角，伸直为 0°。从起始角到峰值角用 smoothstep 从 0 平滑上升到设定强度，超过峰值维持原值。交换两端角度可制作伸直时生效的形态。单个弯角不能区别旋前、旋后，骨点重合时面板报告无法量角。每个演员实例保留独立配置，同名形态会作用于该源模型中所有带此形态的图元。演员先完成动作、表情、唇形和手部接触，再读取此时的骨点，将修形贡献叠加到来源动画及手动权重之上。一个形态上多条驱动相加后通常最高为 100%。

make_arm.py 在 Python 和 NumPy 环境中生成原创三骨 GLB 和一份可编辑示例。JointShapeProbe.cs 仅用于独立验证。把该文件放入一份隔离的 Unity 工程副本 Assets/Runtime 后，通过 DirectorBuild.Windows 构建。将 DIRECTOR_JOINT_SHAPE_PROOF 环境变量设为可写输出文件夹，运行该 Player，并传入 --joint-shape-qa 及 JointShapeStudy.director 的绝对路径。标准包可直接打开同一工程。
