# 导演片场

## 导演片场 · 在自己的地图里试玩

[Windows x64 便携包](https://github.com/caihongqiu417/DirectorStudio/releases/download/director-studio-environment-20261214/DirectorStudio-Environment-win-x64.zip) · [统一 SDK](https://github.com/caihongqiu417/DirectorStudio/releases/download/director-studio-environment-20261214/director-studio-sdk-0.2.0.tgz) · [玩家与编辑实录](https://github.com/caihongqiu417/DirectorStudio/releases/download/director-studio-unified-20261214/DirectorStudio-Play.mp4) · [可编辑工程](StudioKit/showcase/Mountain.directorproject) · [55 项能力索引](StudioKit/COVERAGE.md)

解压后双击 **Play.cmd** 进入山驿。按 E 交谈，空格连招，Tab 换角，Esc 返回创作。双击 **Start.cmd** 编辑自己的作品，按 F5 试玩。地图、NPC、技能和物理共用一份 `.directorproject`。可拖到 Play.cmd 上打开。

**环境互动**　按 G 选天气、设置出生点或编辑规则。Shift 跑动，F 跳跃。选「预览试走」检查效果，采用后回到创作保存。示例中第一招会让脚下局部结冰 8 秒。可直接下载[环境实录](https://github.com/caihongqiu417/DirectorStudio/releases/download/director-studio-environment-20261214/Environment.mp4)、[冰面工程](StudioKit/showcase/Environment.directorproject)、[涉水工程](StudioKit/showcase/Shore.directorproject)和 [Unity 2022.3.62f3c1 接入包](https://github.com/caihongqiu417/DirectorStudio/releases/download/director-studio-environment-20261214/Station-Unity-2022.3.62f3c1.zip)。[接入与复验](StudioKit/ENVIRONMENT.md)

从源码运行需要 Node.js 22.16 或更高版本，在根目录执行 `node StudioKit/launch.mjs --setup`。仅需编辑器的开发者可按[精简检出说明](StudioKit/README.md)跳过 Unity 主工程。已有项目可直接接入 [@director-studio/sdk](StudioKit/sdk/README.md)。

[地图编辑器](MapStudio) · [AI NPC 沙盒](NpcSandbox) · [场景物理 SDK](MapStudio/physics) · [技能编辑器](SkillStudio) · [驿站联动示例](StudioKit/example) · [技能与场景联调](StudioBridge)

## Unity 2022.3.62f3c1

[下载 Unity 示例与离线启动器](https://github.com/caihongqiu417/DirectorStudio/releases/download/director-studio-environment-20261214/Station-Unity-2022.3.62f3c1.zip) · [示例源码与验证方法](StudioKit/UnityProject/README.md)

首次导入遇到 Unity 包管理器路径错误时，双击 `Open-Unity.cmd` 或拖入该版本的 Unity.exe。离线启动器会生成独立的可编辑副本。

在 Windows x64 上用 Unity Hub 添加 `StudioKit/UnityProject`，选择 **Tools → Director Studio → Run Station**。示例接入地图简化几何、NPC 节拍与原声、已缓存的物理轨迹和技能原生首槽采样。它可独立打开。完整的导演片场客户端则打开仓库根目录，需事先用 Git LFS 取回素材。

## 导演片场 Windows 客户端

导演片场是一个独立 Windows x64 剧情编辑器。玩家在同一个客户端摆演员和道具、排时间线、录入表情和对白、试机位与画风，输出视频、静帧或能继续修改的作品包。

**对战导演台**是现在的默认界面：点「开一场对战」，再点招式卡，就能排出带连招、技能、受击、镜头和声音的双人对战，也可以用一句话让副导演起草。原来的全部功能在右上角的「精修面板」里。[三分钟上手](Tools/Guide/对战上手.md) · [接管计划与进度](Tools/Guide/方案/接管计划.md)

10 版把对战导演台做成启动后的工作台。从空工程点「开一场对战」，用招式卡或一句话排出连招、技能、受击、镜头和声音，再导出带声音的影片。示范大约二十三秒，每一招都能再改。兵器仍是光刃，演武台仍是程序生成的场地，贴身时上身仍可能叠在一起。[10 Windows 发行](https://github.com/caihongqiu417/DirectorStudio/releases/tag/director-studio-performance-preview-10) · [三分钟上手](Tools/Guide/对战上手.md)

09 版改善了走步时靴子陷进地面的问题。编辑器按靴面的实际位置给摆动脚留出净空，保留实录跳跃时的双脚腾空。选中演员的「走位」，打开「跟随地表高度」和「双脚贴合地面」，可在自己的动捕和地形上重拍。连续横坡和窄木阶已分别复查，木阶边缘仍有穿入。[09 Windows 发行与可编辑练习](https://github.com/caihongqiu417/DirectorStudio/releases/tag/director-studio-performance-preview-09) · [十段完整原速对照](Tools/Verification/BootClearance/Continuous08/连续地形与木阶.md)

第一次试双人戏，可直接打开 09 的 **Paired-Touch.directorpack**。从当前机位看 Sintel 伸左手，再换到反面看皮手套在第 12 帧擦过 Einar 的金属护臂。两名演员的动作、走位、技能和镜头都能在时间线上修改。想单独研究怎样收住一步，可打开同页的 **Recovery-to-Guard.directorpack**，沿着两条普通身体动作轨看出手如何接回戒备。[收势操作与两版全段复测](Tools/Verification/CombatTravel/Recovery/README.md)

08 版可以给已经排好的双人戏加交锋。打开同页的 **Paired-Contact.directorpack**，或从自己的两条同期动捕开始。在「双人战斗」点「沿用演员表演 · 加交锋」，身体动作、面向和走位由原有时间线控制。把一人的整条走位移远，重新播放，观察接触与粒子怎样变化。片中靠近的一版会在第 14 帧触到，之后仍有袖口与头部交叉。另一段完整原速对照演示怎样把出手动捕的髋部移动补进可拖动的走位键。[08 Windows 客户端、可编辑作品与原速影片](https://github.com/caihongqiu417/DirectorStudio/releases/tag/director-studio-performance-preview-08) · [三个站位的实测](Tools/Verification/PairedBoxing/已有双人表演加交锋.md)

07 版可以分别导演两个人怎样接戏、怎样收势。打开 **Recovery-Rehearsal.directorpack**，选中时间线的交锋，在「表演打点 · 动捕与收势」给出手者或接招者留半秒原动捕。点「动态审片」，从起势看到两人站稳。想保留自己排的走位，选中角色的 BVH 动作，点「按演员朝向对齐动作」。受方已有准备动作时，可另选碰到以后才播放的反应，移动对手再看同一段会怎样落空。[07 Windows 发行与两机位原速对照](https://github.com/caihongqiu417/DirectorStudio/releases/tag/director-studio-performance-preview-07) · [收势的逐帧测量](Tools/Verification/CombatStage/收势续演.md)

06 版附两份表演练习。打开 **Paired-Boxing.directorpack**，可以拆看职业拳手同期录制的一次进身和闪避，分别调整两名演员的表演与走位。打开 **Guard-Rehearsal.directorpack**，可以移动 Einar 的走位键，观察 Sintel 的同一次出手碰到机械手、碰到夹克或擦身过去。每段都有按作品帧率播放的完整影片。[Windows 客户端与练习下载](https://github.com/caihongqiu417/DirectorStudio/releases/tag/director-studio-performance-preview-06) · [同期动捕原件与署名](Tools/Verification/PairedBoxing/README.md) · [双机位原速回放](Tools/Verification/CombatStage/前伸接招与近失-正式双机位.mp4)

从空片场选 Einar 和旅行装 Sintel，在「双人战斗 · 技能」排一次近身交锋。给搭档选择主动防守，可以在原速下看到他屈膝、挪动骨盆、抬起双手。移动搭档再重放，检查现场是否还能接触。单独排迈步动捕时，动作库的「走位 · 随动捕迈步」会同时写入身体动作和路点。[格挡原速对照与编辑方法](Tools/Verification/CombatStage/防守准备.md) · [两名演员的脚步实测](Tools/Verification/MotionTravel/README.md)

在「从示例开始 → 剧情与表演 → 双人牵引 · 握紧与松手」里，选两人何时握住、哪一帧开始拉、怎样松手。把搭档挪远，重放同一段，观察谁还能带动谁。也可以在手部接触轨上说“握住以后晚四帧发力”，按原速试演模型的建议，再决定采用哪一项。[工作台与整段实测](Tools/Verification/PartnerLoad/README.md)

从发行页下载 Windows x64 压缩包，完整解压并启动 `DirectorStudio.exe`。在空片场点「从示例开始 → 剧情与表演 → 牵引与抵住 · 双人同期动捕」，播放 Einar 和 Sintel 的整段牵引表演。全片 82 帧，24 fps，两人的动作和走位都能单独改。想自己排一段，就在空工程里给两位演员选角，再从「表演 → 双人同期动捕」选搭档和动作。[下载 Windows 客户端](https://github.com/caihongqiu417/DirectorStudio/releases) · [双人牵引的源骨架与片场原速对照](Tools/Verification/PairedMotion/同期源双人和片场-原速.mp4)

时间线的「动态审片」可以从起势到收势看完整表演，按作品帧设入点、出点，原速循环或半速检查接触。动作库的「看原动捕」按素材自身的采样率播放源骨架，便于裁剪前先看步法和重心。打开「多图与剧本起场」还能把分镜、演员脚点、台词和镜头一并预排，逐镜修改后采用。[动态复拍与原速影片](Tools/Verification/CombatStage/动态复拍.md) · [分镜与剧本](Tools/Verification/SceneBoards) · [视觉模型实测](Tools/Verification/SceneBoardVision/实测.md)

本项目以《王者荣耀》澜 CG《目标》为画质和表演标杆。验收从空工程开始：玩家用手边的素材导演一场双人战斗，双方都能主动出手，技能能命中、被格挡、落空或击中场景，摄影机随动作移动。改站位或提前出手后，在同一个工程复拍。美术、动画、接触可信度和普通玩家首用分别验收。[总目标与验收片段](Tools/Guide/方案/导演片场交付计划.pdf)

在左侧点两次「＋ 添加演员」选好角色，再点「双人战斗 · 技能」。排好第一段，点「攻守连排」，选谁接演、从实际接触还是从收势接、提前或拖后几帧。下一段会出现在普通时间线上。点「整段全身素排」，可以停在同一帧转到两人背面、俯看或推近检查。回到「成片回放」即可看导演自己的机位和技能效果。「从起势到接触拍横移镜头」会按这两个时刻的全身位置写入机位键，焦距、对焦和曲线均可修改。[空工程实测](Tools/Verification/CombatFromBlank)

拍近身戏时，选「近身武戏 → 全身素排」，在固定机位看两人的脚、肩胯、手和受力。回到拍摄机位，给同一段换「月弧」或「霆闪」，在「动作节奏、技能与接触参数」里改肩臂跟进时机、主形、色板、蓄力长度和冲击。喜欢自己的版本，就在「我的技能演出」收藏。新建另一个工程，选不同演员，在同一个面板点「在当前帧排给这两名演员」即可继续排。若需交给同事，可保存为 `.directorskill`，动捕、调整和相对机位一并带走。[随包技能演出](Tools/Guide/练习作品/自调金霆.directorskill) · [潮台双人战斗练习](Tools/Guide/练习作品/潮台·双人战斗.directorpack)

「调表演节奏」「调技能外观」可直接进入两个精修面板。甄子丹在访谈中谈到，他会在编动作时考虑哪些动作留给中景、哪些拍成全景。片场把这件事交给导演：两人同框，以原速检查重量和节奏，再回摄影轨决定在哪里切近。实机例子里，近身戏换了节奏，原本的格挡变成擦过。拖动出手曲线的一枚打点，再看到两手接上；光效和受击都从新结果发生。[近身改戏与全身素排](Tools/Verification/CombatStage/README.md) · [甄子丹访谈](https://www.gq-magazine.co.uk/culture/article/donnie-yen-interview-2023)

![同一表演帧的五个实际摄影机角度](Tools/Guide/figures/auditions.jpg)

## 打开工作台

完整解压发行包，启动 `DirectorStudio.exe`。从「排第一场戏」开始，或打开自带示例。「从示例开始」会建立可另存的作品。照片、录音和模型在编辑器内导入。作品文件使用 `.director`，跨机器传递用「打包可编辑作品」导出标准 ZIP 格式 `.directorpack`。

[带实拍的玩家上手手册](Tools/Guide/玩家上手手册.pdf) · [各面板与导出说明](Tools/片场入门.txt)

09 版可以把 iPhone 录制的面部表演放上演员时间线。在「表情 → 导入 iPhone 面捕 CSV」试一段单眼闭合，先核对模型的左、右眼，再把张口列指给模型实际具备的口形。选中时间线的「面捕」，在局部曲线上横拖改变时机、纵拖改变幅度。用「实拍三帧 · 改演前后」看同一帧的眼睑和口形，比较过后仍能回到原镜头继续排戏。

从发行目录打开[真人面捕·镜前练习](Tools/Guide/练习作品/真人面捕·镜前练习.directorpack)可以直接改演。旁边的[原始 CSV](Tools/Guide/练习作品/面捕原件/alex_rom_4-eyes-and-mouth.csv)可用在空工程或自己的演员上。练习取自 Alexandre Donciu-Julin 公开的表情活动范围录制，版权、原时间码、选段及多演员同帧对照见[来源与复测](Tools/Verification/FaceCapture09/实录来源与成片复核.md)。

08 版可以在原动作上单独给胸、肩、肘或其他已映射关节排起势与收势。在演员「姿势 → 各关节起势与收势」中拖曲线控制点，再点「看三帧表演对照」检查手臂有没有抢在身体前面到位。导入自己的杯子后，选中杯子点「拿在手里」，直接在把手表面指定掌心贴合的位置和握向。在时间线「持握穿戴」里拖动整段或裁剪首尾。两种操作都写回当前作品，可以撤销、另存、打包后继续编辑。

首次试用可从右上「打开」载入发行包里的[真人动捕·局部重排](Tools/Guide/练习作品/真人动捕·局部重排.directorpack)或[自选握点·青釉杯](Tools/Guide/练习作品/自选握点·青釉杯.directorpack)。前一份带原始 BVH、可编辑的颈骨映射和点头轨，后一份带自制杯子模型、角色腕姿与持握区间。

[用《目标》的表演要求评审导演片场](Tools/Guide/表演评片.md)收录制作团队公开分享的返工案例，对应玩家能操作的轨道、已复测的效果、试用与评片方法。

在「数字艺术 → 海上纸灯 · 错峰排演」中，先拖过第一盏灯的两个位置键，再生成五盏相隔六帧起势的纸灯。每盏都能单独改时间、弧线和材质，作品包只需一份模型。试自己的道具时，导入模型，选「成组排演 · 错峰运动」。纸灯的几何、绢纸花纹与内嵌贴图由[原创制作脚本](Tools/lantern_ensemble.py)生成。

双人戏可从「粘贴双人对白本」逐行读台词、预排说话者和停顿，写入后再逐句录音。在「姿势 → 在视口摆手腕」用镜头平面内的拖动和深度按钮调整肩、肘，确认后得到可继续编辑的姿势键。要看灯形对眼神光的影响，打开「数字艺术 → 人像柔光箱 · 横竖对照」，比较同一演员在两组灯面方向下的路径追踪校样。

## 项目组选型与角色试镜

[导演片场技术选型](Tools/Guide/方案/导演片场技术选型.pdf)给出 Windows 宿主、分镜到成片、AI 接入和现场试用方案。开会时可从客户端直接打开 [Snow 表演绑定试镜](Tools/Guide/方案/Snow·表演绑定试镜.directorpack)，分别调整闭眼与撮口。Snow 的作者表情来自离线准备的静态胸像，客户端可编辑两种形态及它们的组合。原身体绑定、造型稿和动画示范可从 Blender Studio 的角色页取得。Snow Rig © Blender Foundation | studio.blender.org。作品包内附来源和加工记录。

[两副角色的试镜记录](Tools/Verification/FilmCasting/试镜记录.md)列出作者形态、眼睛材质、发片和移植过程中实拍到的差别。

## 实现与复测

在「物理与互动 → 渡口的罗盘」试一次实际交接。选演员的「表演」可截取另一份 BVH 动捕并用在这副骨架上。点击第 63 帧交接标记，在拍摄画面定位置，分别调整两只手。打开「画风 → 切点前后 → 放大对照」，并排看前后镜头，或用「划像」拖动分界比较肤色和天空。点中满意的帧，回到画风页「定当前帧」，把这一格留作全片、场次或单镜参考。

「数字艺术 → 拉丝铜饰」让两枚铜饰共用一件 GLB。单独更改一枚铜芯的高光方向，包边和另一枚仍从各自材质取值。外部动作解码、真实客户端导入及源文件搬运的复测入口位于 [Mocap](Tools/Verification/Mocap)，演员骨架与动作混合的数值测试位于 [Retarget](Tools/Verification/Retarget)。

换完布景或演员动作，可选中道具，点「测量道具在镜头里的可见度」。工具把同帧的道具独照和片场深度逐像素比较，标出画内被遮挡的区域。用《渡口的罗盘》第 82 帧可以检查收手后还能看到多少盘面。测试入口见[道具可见度](Tools/Verification/Visibility)。

当前主工程以 Unity 2022.3.62f3c1 验证，旧版录像与部分适配记录来自 Unity 6000.2.6f2。时间线、模型映射、取景、模块拼装、可塑地形、路径规划和编辑界面均在 Player 中运行。最终画质使用项目的 GPU 路径追踪和线性 HDR 去噪，静帧与动画读取同一份场景状态。开发时在项目根目录运行 `./Tools/Build.ps1 -Editor "路径/2022.3.62f3c1/Editor/Unity.exe"`，程序写入 `Build/Windows`。素材与原生二进制使用 Git LFS，首次检出需取回实际内容。

从客户端入口复测一次路径、布料或表情后，可对照 [路线验证](Native/Route)、[表面接点](Tools/Verification/InstanceSockets)、[关节驱动修形](Tools/Verification/JointShapes) 和 [冷缓存作品包往返](Tools/Verification/WorkPackage)。随包资源的来源与许可存放在 [Licenses](Assets/StreamingAssets/Licenses)。光照、材质和成片效果取决于素材实际具有的贴图、骨骼、形态键及镜头布置。

06 的回归覆盖[对白本](Tools/Verification/DialogueScript)、[腕点拖动](Tools/Verification/Wrist)、[弧形道具阵列](Tools/Verification/Ensemble/verify_ensemble.py)和[海面天气](Tools/Verification/Sea)。海湾沿用场次的风力关键帧，在视口、路径追踪和快门采样中读取同一个波相。

08 用外部步行动画、原创演员和不同帧率复测[逐关节时间曲线](Tools/Verification/PoseTiming/复测.md)。[外部骨架回归](Tools/Verification/GenericRig/复核.md)用作者声明的 VRM 节点绑定，把骨名换成随机字符串后再驱动同一动作。缺少指骨、面部形态键或依赖离线控制器的绑定会限制可编排的细节。
