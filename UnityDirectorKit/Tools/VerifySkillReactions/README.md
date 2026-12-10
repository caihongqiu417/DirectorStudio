# 在技能里编排对手受击

选「技能 → 对手受击」。轻击预设取侧身受击，峰值权重 0.48，总时长 0.42 秒。重击预设取正面受击，峰值权重 1，总时长 0.88 秒。这些参数是样例起点。点「调受击」可以改为正面、侧身、格挡、后撤，或按来向选动作，再调权重、持续时间和进入、收回的秒数。点「用在演出」安排施放者和时刻，选中演出里的施放段可读命中、遮挡或落空。旧作品继续使用原有的按方向取片与原片时长。

在普通 Windows 工作台实测中，将第一项技能从轻击改为重击，换为后撤，调到 0.72 权重、总长 1.27 秒、0.08 秒进入、0.37 秒收回。两次存档只有这项技能的六个受击字段发生变化。第 16 帧附近，轻击版 Einar 只侧身，编辑后出现明显的后仰屈膝，第 26 帧仍在后撤姿势。第 95–104 帧对手已走出范围，施法者完整伸手并放出电弧，对手继续原来的动作。两次都从客户端「录制排演」录了 125 帧，第二次从另一进程重开。重录每帧 RGB 绝对误差取全图均值，最大约 0.0018/255。[编辑后的工程](../../Examples/EditableReactions.director.json)

运行时先取真实接触发生的时刻、位置、方向与目标。对每个目标只采最近一次命中；新的短反应收完后，旧的长反应不会再次浮出来。显式选择的动作从该角色的 `CastAppearance.motions` 映射，宿主可以绑定和角色骨架相配的其他剪辑。进入和收回控制叠加权重，`SkillReaction.WeightAt` 使用平滑曲线，`CastPerformer.BlendPose` 在现有 Playables 混合器上采样。它不写根位置和骨骼缩放。若角色缺少选定的剪辑，受击结果仍以真实命中记录，界面提示缺少动作。角色刚体冲量、肌肉和布料模拟另有各自的求解问题。

设计时参考了 Rose、Cohen 与 Bodenheimer 将角色动作与连续风格参数分别控制的工作。本版控制的是已有剪辑的时间与混合权重。Unity 的 Playables 示例和官方包装源码用于核对混合器如何连接动画输出，Bollo 在 GDC 的原速转场对照用于检查两段表演交接时有无弹回。[论文作者页](https://eecs.vuse.vanderbilt.edu/people/bobbyb/pubs/VandAdv98.html) · [Unity 6.2 Playables 示例](https://docs.unity3d.com/6000.2/Documentation/Manual/Playables-Examples.html) · [UnityCsReference，AnimationPlayableUtilities.PlayMixer](https://github.com/Unity-Technologies/UnityCsReference/blob/master/Modules/Animation/Managed/AnimationPlayableUtilities.cs) · [David Bollo，GDC 2018](https://gdcvault.com/play/1025165/Inertialization-High-Performance-Animation-Transitions)

从 UnityDirectorKit 目录运行下列命令。测试脚本用同一套正式构建方法编译，普通启动进入玩家工作台，带专项参数才会启用探针。另一个进程重开后逐项比较。Einar 和 Knight 复测覆盖正常命中、木箱挡住一人、换动作、出范围落空、长短反应打断和倒带。对相同的前胸受击剪辑，仅把峰值权重由 0.25 改至 1，Einar 的最大局部关节转角从 7.8° 变为 31.5°，Knight 从 6.7° 变为 26.8°。不同剪辑的幅度依具体绑定而变。

```powershell
$editor = Read-Host 'Unity.exe 路径'
python Tools/VerifySkillReactions/verify.py --unity $editor --host C:/Temp/DirectorReactionCheck
```

复查手工调整时，将生成的 `Out/reaction-evidence/受击排演.director.json` 复制到新的作品目录。通过「打开」选择它，改第一项技能并保存。两次打开同一工作台各点击一次「录制排演」，再运行 `compare_ui.py 原始证据目录 作品目录 对照输出目录`。当时使用的鼠标操作记录与先后顺序也随附在对照旁边。
