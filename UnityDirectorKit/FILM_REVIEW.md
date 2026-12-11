# 从空场排出六人交手

在「演员 → 编排多人交手」中，两组各放三人，给两个组设入场错开，创建阵容。示例保留了三组对戏目标、22 个走位点和三个绑定六名演员的镜头关键帧。「技能」页的霜环由甲组第二人施放，2.42 秒开始起势，2.85 至 2.88 秒依次波及三人。另一位演员放出弧光，在 5.29 秒触及两人。导演还能改为轻击、重击，或给当前角色指定后撤或格挡。移动目标或加入遮挡后，落空会保留施法动作。[六人原速片段](Examples/EnsembleSix.mp4) · [技能评估入口](Packages/com.cinematic.director/Runtime/Skills/SkillWorkbench.cs)

## 海岸镜头中改了什么

同一份双人走位和镜头轨重新拍了 313 帧。导演在客户端指定一种阔叶树高 4.5 米，设路肩为 0.88 米，选用海岸晨光 EXR，调整背景曝光，并从天空亮部建立可调方向光。原有天光关掉后，演员衣服和路面上的高亮降低。两次独立客户端的整段输出，解码后平均每通道绝对差为 0.00138 个 8 位色阶。这项比较反映作品重开后的回放一致性。[海岸原速片段](Examples/TideCoast.mp4)

![两次保存的作品在 5.50 秒时的同机位实拍](Examples/CoastComparison.jpg)

这些调整可以迁移到其他场景。斜路渡口 180 个截面的道路边界误差由 0.232 米降至 0.153 米。海岛和渡口各用 1,369 条射线核对，软边调整前后地面支撑位置一致。海岛和另一座峡谷中的 43 株树也检查了树干碰撞。天空使用导演相机的独立 Skybox。换天空和改曝光后，宿主相机同像素的 RGB 保持原值。自带两幅全景及自行导入的 PNG、JPG、EXR 都由同一入口加载。[有符号距离场论文](https://theoryofcomputing.org/articles/v008a019/) · [路肩实现](Packages/com.cinematic.director/Runtime/Map/MapSurfaceBoundary.cs) · [天空的作者与许可](ThirdParty/Panoramas-CC0.md)

## 看片时仍能发现的问题

双人片约 2.5 秒，右侧演员的轮廓叠进树皮。4.5 秒左右，特效亮边比受击的上身变化更抢眼。第 178 至 181 帧，靴尖与对方头部之间仍看得到背景，这个动作在画面里只能读作远程弧光命中。六人片开场有三人的轮廓重叠，六人共用同一外观，远机位还能看到排演台边缘。位于取景范围内和动作清楚可辨需要分别验收。接触锁定、脚底与手部 IK、多人物衣物碰撞和电影级路径追踪输出仍是后续工作。

## 多人对戏与技能复用的下一轮验收

前一节记录早期六人片的观感。0.2.4 已能给手脚排带时间区间的接触，支撑脚另有实拍。[接触拍点回执](Examples/Verification/touch-beat.json) · [靴底支撑整段](Examples/Verification/FootSupport.mp4)

在新场景中排一段三人围绕同一角色的戏。导演先定谁和谁对戏、哪一拍交会，再决定是否换动作。EA 的 Henry Allen 在《Madden》《FIFA》讲解中把角色和现场定位点都用作交互参照，并区分了单人过渡到配对动作与多人同步选帧。Ubisoft 的 Simon Clavet 用当前姿态和未来轨迹检索源帧，同时保留攻击类型等人工标记。SDK 可先让导演指定拍点，分别检查接近、接触与收势。Daniel Holden 的公开实现可核对足部、髋部与轨迹特征如何参与搜索。代码采用 MIT，示例动捕数据另有非商业、禁止改作条款。[EA 原讲](https://gdcvault.com/play/1027465/Animation-Summit-Environmental-and-Motion) · [Ubisoft 原讲](https://gdcvault.com/play/1022985/Motion-Matching-and-The-Road) · [检索实现](https://github.com/orangeduck/Motion-Matching/blob/main/database.h#L519-L555) · [代码与数据许可](https://github.com/orangeduck/Motion-Matching#learned-motion-matching)

原版独立客户端的「对戏动作库」能分别裁攻方、应对方的源动捕并留出收势。「成组排演」会生成可单改的**道具**错峰关键帧。SDK 可借鉴这种操作，让演员共享同一个拍点后仍能单独错开。特效可参考 Unity VFX Graph 的做法，由演出传入命名事件、落点和颜色，粒子在 Spawn、Initialize 中读取。下表以 SDK 0.2.4 为基线，现有内置特效通过 SkillEnergy 求值。外部 VFX Graph 对接仍待实现。[原版动作库](https://github.com/caihongqiu417/DirectorStudio/blob/569d16a981d6d569603785d16cbc4d3b2ef06e2e/Assets/Runtime/CombatMotionLibrary.cs) · [原版错峰道具](https://github.com/caihongqiu417/DirectorStudio/blob/569d16a981d6d569603785d16cbc4d3b2ef06e2e/Assets/Runtime/DirectorWorkbench.Ensemble.cs) · [Unity 17.2 事件文档](https://docs.unity3d.com/Packages/com.unity.visualeffectgraph@17.2/manual/Events.html#event-attribute-payloads) · [SendEvent 公开绑定](https://github.com/Unity-Technologies/UnityCsReference/blob/master/Modules/VFX/Public/ScriptBindings/VisualEffect.bindings.cs)

| 导演在普通客户端操作 | SDK 已有 / 待补 | 原速看片判定 |
| --- | --- | --- |
| 选扇形技能用两次，第二次把对手从乙换到丙 | 已有演员「面向」、单次「改施法者」和范围判定。「只为这次指定瞄准目标」待补。 | 第二次要能看清转身朝丙释放。第一次仍朝乙。是否受击由当时范围、遮挡共同决定，范围内还可波及旁人。 |
| 把第二次施放提前 6 帧。在两人中间加木箱，选「受布景阻挡」，再挪开 | 已有「移到游标」、判定离地米数、受击／阻挡回执。单次释放、触景、受击各换美术特效待补。 | 在 24 fps 下只有第二次起势提前 0.25 秒。遮挡时施放继续、墙后演员不受击，撤去木箱重算。同机位看起势到收势，再倒带看有无残留特效。 |
| 「编排多人交手」设一对三，让其中一人晚半秒响应 | 已有「每组错开」、演员走位点到达时间、单段表演。一次移动某位演员整组相关拍点、保留其余人的手调待补。 | 三人从不同位置入场，点名那位晚 12 帧，其余人的站位和拍点照旧。换侧机位看鞋底、互相遮挡及接触处。 |
| 「存入本机库」，新建陌生场景并换两名不同身形的演员，载入同一技能 | 已有跨作品复用技能定义，需在新作品重选施法者。跨作品复用整段群戏并重绑角色待补。 | 重开新作品，动作、作用范围、波峰和收势都须可辨。演员换路后允许落空，缺受击动作应在窗口可见。 |

用相同机位和帧段录下改前、改后两条 24 fps 全片，先正常播放，再按帧号核查接触和遮挡。既有六人片与换场对照可作为起点。表内待补项需在后续版本留下可编辑的新工程和整段实拍。[六人作品](Examples/EnsembleSix.director.json) · [六人原速](Examples/EnsembleSix.mp4) · [六人换场](Examples/TwinPoolsEnsemble.mp4) · [技能面板](Packages/com.cinematic.director/Runtime/Skills/SkillWorkbench.Editor.cs)
