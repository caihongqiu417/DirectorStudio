# 掌垫和鞋底的骨架标定

在外观的 **Cast Skeleton** 里把两段手臂、两段腿及腕踝绑定到预制体的骨骼路径。唯一的完整骨名也可以直接使用。Humanoid 先从 Animator Avatar 读取标准骨骼。没有按模型标定时，手部接触点取腕骨到中指第一节的 60%，脚部取趾根，缺少指趾骨时使用腕踝原点。[骨架配置](../../Packages/com.cinematic.director/Runtime/Cast/CastSkeleton.cs) · [Unity 骨骼查询](https://docs.unity3d.com/6000.2/Documentation/ScriptReference/Animator.GetBoneTransform.html)

Einar 与骑士的八个接触点取自 Unity 导入后的实际蒙皮。静止模型上，在掌骨中部朝内侧、前脚掌朝鞋底各放一个搜索点，求指定掌片、手套或靴底上最近的三角形位置。把位置换算至腕、掌骨或趾骨局部空间，随骨架资源保存。输入是模型单位；工作台报出的间隙是世界米。大幅屈指及材质位移会让绑定点与可见皮肤出现偏差，换手套或鞋子时可重新标定。[Einar](../../Packages/com.cinematic.director/Runtime/Resources/DirectorSkeletons/Einar.asset) · [骑士骨架](../../Packages/com.cinematic.director/Runtime/Resources/DirectorSkeletons/KayKit.asset)

求解器沿用 DirectorStudio 的两骨 IK。先从当前表演取得弯肘或弯膝的方向，把该平面转向目标，再按余弦定理求中间关节。只混合两个关节的局部旋转，超出骨长时报告最终间隙。Unity FPS Sample 同样分开处理骨架对应、接点偏移与权重。论文详细推导了肘膝在两段骨长约束下的可行位置。[本包求解器](../../Packages/com.cinematic.director/Runtime/Cast/CastPerformer.Contact.cs) · [Unity FPS Sample 源码](https://github.com/Unity-Technologies/FPSSample/blob/master/Assets/Scripts/Game/Modules/Character/Animation/AnimationJobs/TwoBoneIkJob.cs) · [Tolani、Goswami、Badler，2000](https://www.ambarish.com/paper/Tolani_Goswami_Badler_IK.pdf)

从仓库根目录运行 `python Tools/VerifyCastContactRig/verify.py --unity <Unity.exe>`。测试在 Win64 Player 里采样 Einar、骑士与按独立 T 姿创建的 Humanoid。每人测试 49 个姿态 × 四个肢体，包括同帧改权重、倒带、未绑定模型和超出伸展极限 0.45 米。骨长、根位置、实际间隙保留在回执里。测得的是接点位置，人体关节角度是否自然仍需从演出机位判断。[回执](../../Examples/Verification/rigs.json)
