# Einar 的坡道与台阶步行

在演员的走位上启用地形步态，或给一段走位选择「上坡步行」「上台阶」「下台阶」。三个动作均来自外部演员的全身光学动捕。Einar 的 Generic 骨骼长度、手指和网格沿用角色原件。每条 `.anim` 都能独立替换，工程通过角色资产中登记的稳定 ID 找回导演指定的动作。

| 客户端中的名称 | CMU 来源与源帧（从 0 计，两端包含） | 源时长 | 两次左支撑之间的水平距离和高度变化 | 登记坡度 | 沿承重面的速度 |
|---|---|---:|---|---:|---:|
| 上坡步行 | 74_19，172–257，60 Hz | 1.417 s | 1.129 m，+0.290 m | +14.38° | 0.823 m/s |
| 上台阶 | 114_09，582–780，120 Hz | 1.650 s | 0.829 m，+0.329 m | +21.68° | 0.540 m/s |
| 下台阶 | 114_09，781–954，120 Hz | 1.442 s | 0.750 m，−0.321 m | −23.20° | 0.566 m/s |

CMU 将 74_19 登记为「slope 3」。BVH 转换说明记录了统一写入 120 Hz 的处理，此处按 CMU 对 74 号演员的 60 Hz 记录还原速度。114_09 的作者描述是上下楼梯。角度是脚在连续两次左支撑位置之间的升降与水平位移的反正切。台阶的数值表示这段路径的平均倾斜程度。用「下台阶」给缓坡试动作时，膝和踝仍在表演台阶下降。[CMU 74 号演员索引](https://mocap.cs.cmu.edu/search.php?subjectnumber=74) · [74_19 转换说明](https://github.com/una-dinosauria/cmu-mocap/blob/09a07f54f3bbb58797325f009282d0b2048a2871/READMEFIRST.txt) · [114_09 的转换和清理记录](https://huggingface.co/datasets/EntVista/metrixel-cmu-mocap-clean/tree/6fb1a0e673f023f44684fd53aeb695e492aa36d5)

`prepare.py` 先用既有 [bvhio.py](https://github.com/caihongqiu417/DirectorStudio/blob/569d16a981d6d569603785d16cbc4d3b2ef06e2e/Tools/Fight/bvhio.py) 从局部旋转按层级算出每个关节的世界位置。原文件 Y 轴向上，长度乘 `0.0254 / 0.45` 得米。脚中心取脚踝和脚趾关节的中点。速度降至 0.22 m/s 以下并维持约 60 ms 的时刻用来估计该周期中下一次左支撑的开始。这是运动学估计，采集文件没有地面反作用力。各片段的起止帧、相位和原件 SHA-256 记在 [source-measures.json](source-measures.json)。[CMU 长度说明](https://mocap.cs.cmu.edu/info.php)

`BakeGaits.cs` 将骨段朝向和轴向旋转写入 Einar 现有的动画路径，留出由演员路线提供的位移。骨盆保留左右摆动和相对支撑脚的升降。最后 22% 的循环逐渐校正原始两帧的姿态差，首尾关键帧共用跨循环导数。Unity 导入后会用 `AnimationClip.SampleAnimation` 在原角色上检查半拍的脚踝位移和一整拍的闭合，保留每条动作的 `BAKED_GAIT` 记录。

平地使用角色既有 Quaternius Walk 循环，稳定 ID 为 `ual-einar-walk-v1`。对 Einar 的 1.3333 秒整拍采 240 个间隔，左鞋首次向下越过 5 毫米处在相位 0.116667。取鞋位最低 35% 的时段，从相对于根节点的向后速度估得 1.095 m/s。这个速度是对 Einar 适配的观测值。[原平地样本与复现](https://github.com/caihongqiu417/DirectorStudio/tree/c843df3/UnityDirectorKit/Tools/VerifyGaitCycle)

## 重新加工

1. 将 [74_19.bvh](https://raw.githubusercontent.com/una-dinosauria/cmu-mocap/09a07f54f3bbb58797325f009282d0b2048a2871/data/074/74_19.bvh) 与 [114_09 BVH](https://huggingface.co/datasets/EntVista/metrixel-cmu-mocap-clean/resolve/6fb1a0e673f023f44684fd53aeb695e492aa36d5/data/114_09__walking-up-and-down-stairs__120fps.bvh) 放入工作目录，分别命名 `74_19.bvh`、`114_09.bvh`。核对 `source-measures.json` 的输入哈希。将上述固定版本的 `bvhio.py` 保存到单独目录。
2. 安装 NumPy。从 `UnityDirectorKit` 目录运行 `python Tools/PrepareGaits/prepare.py --bvh-tools <bvhio目录> --source <动捕目录> --out <测量目录>`。输出 `directions.json` 以及新的测量记录。
3. 准备安装了本 SDK 的临时 Unity 6000.2.6f2 工程。复制 `BakeGaits.cs` 至 `Assets/Editor/`，将环境变量 `DIRECTOR_GAIT_INPUT` 设为 `directions.json` 的完整路径。在该工程执行 `Unity.exe -batchmode -nographics -quit -projectPath <临时工程> -executeMethod BakeGaits.Run -logFile <日志>`。Unity 把三条中文名称的 `.anim` 写入 `Assets/BakedGaits/`。
4. 更新既有 SDK 动作时，只替换 `Runtime/Resources/CinematicGuest/Gaits/` 中相应 `.anim` 的内容，保留它原有的 `.meta` 和 `DirectorCastProfiles/Einar.asset` 中的动作 ID。曲线与坡度来自同一次测量。接入其他演员时按其真实绑定重新烘焙，并把本次源条件登记到该演员自己的 `CastAppearance.terrainGaits`。
