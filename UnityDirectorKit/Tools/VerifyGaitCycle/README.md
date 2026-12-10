# 量出走路片段每周期应前进多少米

本实验在 Unity 6000.2.6f2 的独立 Direct3D 11 Player 中从 0.2.1 正式 TGZ 实例化 Einar 和骑士。让演员沿 2.25 米直线走 1.5 秒，逐帧读取舞台根、髋骨和两个鞋底锚点。然后固定舞台根，在该实例的 Animator 上只播自己的走路片段，再记录整个原地周期。原片关键帧采样率均为 24 fps，每周期的 240 个测量区间来自引擎插值。[原始结果摘要](../../Examples/Verification/GaitCycle/README.md)

### 运行

在 Windows 上准备该版本的 Unity Editor 及 Windows Build Support、Git、Python 3.11 以上和发行包 `com.cinematic.director-0.2.1.tgz`。在 UnityDirectorKit 目录执行：

```powershell
python -m pip install numpy pillow pywin32
python Tools/VerifyGaitCycle/verify.py --editor 'D:/ProgramFiles/Unity6.2/Editor/Unity.exe' --archive 'C:/DirectorTest/com.cinematic.director-0.2.1.tgz' --output 'C:/DirectorTest/GaitCycle'
```

脚本把 TGZ 作为本地压缩包安装进独立测试宿主，要求 Package Manager 返回 `LocalTarball`，编译并在独立 Windows 桌面启动 Player。原版 BVH 读取器和两份片源取自 DirectorStudio 仓库。稀疏检出时读取同一提交的 Git 对象；如果研究工具单独存放，可用 `--source-repo` 指定完整仓库。输出目录包含两位演员及两份 BVH 的 CSV、Unity 实际读取的骨名与动画，以及汇总 `results.json`。如已有 CSV，可在同目录单独重算：

```powershell
python Tools/VerifyGaitCycle/analyze.py C:/DirectorTest/GaitCycle
```

### 鞋底滑移的算法

将走路循环相位记为 0 到 1，舞台固定且演员朝 +Z。一个相邻采样区间里，鞋底相对演员移动了 `Δz` 米，经过的相位为 `Δp`。如果演员每周期前进 `D` 米，则世界里的鞋底前后位移为 `Δz + D × Δp`。理想支撑期间这项接近零。取左鞋相对较低而向后摆动的区间，按 `−Δz / Δp` 的中位数估算 `D`。右鞋只用高度划分区间，所有方向的位移都参与验证；再交换两脚重测。水平误差同时包含横向位移。

低位按单只鞋在一个周期中从低到高的 25%、35%、45% 分别检验。假设舞台根匀速 1.4 m/s，用一组已有相位的实际时间归一化误差；步距缩短，同一相位占用的时间也随之缩短。结果同时保留低位区间内累计水平位移、平均滑速和均方根滑速，使短时滑动也能被看到。低鞋是推测的支撑候选。步态中绕前掌滚动、鞋底变形和斜坡着地仍需结合模型和原速录像审查。

### 两份 BVH 的复用入口

| 作用 | 原项目中具体从哪里读 | 便携工程可接在哪里 |
|---|---|---|
| 查找源帧 | [DirectorLocomotion.At / Choose](../../../Assets/Runtime/DirectorLocomotion.cs) 读轨迹、转向、连续双脚特征。带实际地形的是 [TerrainMocapMatcher.Index / Select / Choose](../../../Assets/Runtime/TerrainMocapMatcher.cs)，把约 120 Hz 的源片量成 24 Hz 特征，读取当前及前后地面的支撑高度。 | 将所排路线和两侧的地面查询传给选择器。这里在独立分析里仅测了初次选择的速度和高差两项，下一段衔接与逐帧选样仍要另验。 |
| 骨骼对应 | [BvhClip.Parse / Sample](../../../Assets/Runtime/BvhClip.cs) 按每个 BVH 头部通道顺序重建姿态。[ActorMotionRetarget.Binding](../../../Assets/Runtime/ActorMotionRetarget.cs) 由角色对应骨的静置轴与真实骨长计算旋转基和长度换算。 | [CastPerformer.BindContactSkeleton / TryBone](../../Packages/com.cinematic.director/Runtime/Cast/CastPerformer.Contact.cs) 已可在两名 Generic 演员上逐根取得双腿。源片左腿用 lfemur、ltibia、lfoot，足尖可另取 ltoes。目标分别是 Einar 的 DEF-Thigh.L / DEF-Knee.L / DEF-Foot.L，以及骑士的 upperleg.l / lowerleg.l / foot.l。 |
| 播放 | 旧绑定的 `SamplePose`、`BlendWalking` 将源骨旋转转到目标骨的局部坐标；作品路线决定演员的平面位置。 | [CastPerformer.Sample / SetLoop](../../Packages/com.cinematic.director/Runtime/Cast/CastPerformer.cs) 用手动求值的 PlayableGraph 播各自 FBX 里的绑定片段。两份外来 BVH 须先为目标 Generic 骨架换算姿态，或烘焙为同路径曲线后再挂到演员。此次 Player 实测原生走路，BVH 另行采样。 |
| 鞋底与地面 | 旧绑定的 `MeasureGait` 量踝，`BuildSupport / SupportOffsets` 会沿足部子树另查更低的足端及相对位移。 | [TryContactPoint / SolveContact](../../Packages/com.cinematic.director/Runtime/Cast/CastPerformer.Contact.cs) 使用演员已标定的鞋锚。[MapCastGround.TryAt](../../Packages/com.cinematic.director/Runtime/Map/MapCastGround.cs) 可取得地面或桥的真实命中点。这次读取的是鞋锚世界位置，A/B 没有启用锁脚求解。 |

该两份 BVH 声明根平移为 XYZ、旋转为 ZYX、帧间隔 0.008333 秒。原版读取器将 Z 平移和骨骼 offset 的 Z 取反，同时反转 X、Y 旋转角，组成 Unity 局部四元数。BVH 位置通道本身没有米制元数据，报告保留原单位和按**两侧大腿、小腿总长比**换算的各演员米值。这项换算用于评估源髋和脚的移动，循环步幅独立从实际鞋底曲线测量。
