# 技能编辑器证据清单

星织首屏建议展示「抬手放出光球」「挥出近身光弧」这样的完整表演。玩家选中一段后才需要选路线，接下一段时才需要区分「命中后」和「状态生效后」。这是本模块的设计取舍。以下按资料性质列出依据，PDF 页码从封面算起，录像时间从 GDC 播放器 00:00 算起。

## 一手资料

| 公开项目与定位 | 能从原图、录像或作者说明核实的职责 | 对星织有用的区分 |
|---|---|---|
| Blizzard，Dan Reed，GDC 2017。[Statescript，第 5、7 页](https://media.gdcvault.com/gdc2017/Presentations/Reed_Dan_NetworkingScriptedWeapons.pdf#page=7) | 第 5 页给出实际子图，第 7 页并排画出四类节点。入口向外启动，条件将输入分向真或假，动作示例赋值后继续，等待状态接收开始或中止，并区分完成与中止出口。 | 一条连线可以表达“何时继续”。显示文案应能看出触发原因。 |
| Blizzard，同一分享。[第 9、10 页，属性编辑器](https://media.gdcvault.com/gdc2017/Presentations/Reed_Dan_NetworkingScriptedWeapons.pdf#page=9) | 属性可以嵌套。第 10 页距离表达式的两个位置分别来自 Source 和 Target，两个取值在属性面板中展开。 | 「追着谁飞」适合作为路线积木的详情。取值来源与下一段的触发条件各有职责。 |
| Blizzard，同一分享。[GDC 原会录像，09:59、10:35](https://www.gdcvault.com/play/1024041/Networking-Scripted-Weapons-and-Abilities) | 实际定位两帧。09:59 的 TED 编辑窗口中，入口连到按钮状态，上方子图内有等待、赋值和镜头节点，下方有布尔条件和运动修改。10:35 的游戏视图上叠着运行图，右侧显示实例变量。 | 编写时看“设定了什么”，试放时看“实际上走了哪条线”。后一视图是运行观测。 |
| Blizzard，同一分享。[第 21 页，运行时计时](https://media.gdcvault.com/gdc2017/Presentations/Reed_Dan_NetworkingScriptedWeapons.pdf#page=21) · [第 28、29 页，等待节点数据和 C++](https://media.gdcvault.com/gdc2017/Presentations/Reed_Dan_NetworkingScriptedWeapons.pdf#page=28) | 运行时按命令帧计时。等待节点存储时长及两个出口，激活时按时长安排结束事件，并分别处理完成和中止。 | 星织沿用自身协议中的秒与作品帧率。「等半秒」可以是边上的属性。 |
| Epic Games，Action RPG。[技能任务原图](https://d1iv7db44yhgxn.cloudfront.net/documentation/images/f5d35850-116e-4538-b621-3e6288ef4d6d/sampleabilitytaskbp.png) · [UE 4.27 示例解说，首图及 WeaponActor 段](https://dev.epicgames.com/documentation/en-us/unreal-engine/melee-abilities-in-arpg?application_version=4.27) | 图中启动后提交，再按布尔返回值分支。播放动作任务的事件执行出口连到应用效果，事件标签和事件数据通过两条独立数据线传入。图中淡出、被打断和取消均接到结束技能，完成出口可见且空接。文档说明武器重叠时构造带目标和发起者的事件。 | 「出手」「碰到谁」「状态是否生效」是三个问题。换位后接触时刻可能改变。 |
| Epic Games，UE 4.27。[Montage 分段原图](https://d1iv7db44yhgxn.cloudfront.net/documentation/images/c36c34dd-684d-42d6-a9b5-2049b676b1b6/montagesectioncomplete.png) · [Creating Montage Sections 与 Section Relationships](https://dev.epicgames.com/documentation/en-us/unreal-engine/editing-an-animation-montage?application_version=4.27) · [Animation Notifications，Notify States 小节](https://dev.epicgames.com/documentation/en-us/unreal-engine/animation-notifications-notifies?application_version=4.27) | 分段图上方按时间排列动画，显示开始、循环和结束位置，下方列出段与预览关系。普通通知标一刻，通知状态可以拖起止端改变区间。ARPG 的蒙太奇通知状态给重叠事件指定标签。 | 时间轴适合改出手点、间隔和时长。是否接触由实际事件决定。 |
| Blizzard，2019 年面向玩家的 Workshop。[原教程，Adding a Rule、Adding a Condition、Adding an Action 与 Debugging Your Script](https://news.blizzard.com/en-us/article/22938941/introducing-the-overwatch-workshop) | 玩家规则有一个事件、可选条件列表和有序动作列表。动作需要值时出现输入项，有输入的值会展开下一级。Inspector 可查看执行中的动作和条件。这是公开自定义模式工具，与上表的开发团队 TED 窗口面向不同作者。 | 先问「什么时候接」，再问「等多久」。打开详情才出现相关值。 |

Epic 提供含 Gameplay Ability System 与 C++ 的可取得样例。本次阅读了官方图解和示例发布页，并用下方公开移植代码交叉核对回调。Blizzard 技术分享公开了等待节点的实现片段。索引复用这些材料里的职责划分，并使用星织自身的五种边条件和现有积木键。[Epic 示例发布页](https://www.fab.com/listings/ef04a196-03c1-4204-998a-c7d5264fade7) · [Blizzard 实现片段，第 29 页](https://media.gdcvault.com/gdc2017/Presentations/Reed_Dan_NetworkingScriptedWeapons.pdf#page=29)

## 二手经验与交叉核对

- Guillaume David（CNAM-ENJMIN，2021）第 1 页图 1 用 ARPG 蓝图讨论如何让设计师使用 GAS。文章指出通用框架仍需要项目团队制作适用工具。端口的接线以上方 Epic 原图为准，两个版本的图注或布局可以不同。[论文，第 1 页图 1 与引言](https://blog.cnam.fr/medias/fichier/ue-gas-from-programming-framework-to-deisgner-s-tool_1643896090840-pdf?ID_FICHE=1004732&INLINE=FALSE#page=1)
- Martin Dahlgren 的 UE5.5 社区移植中，同一任务的第 77 行发出完成回调，第 91 行传递标签与事件数据，第 131 行按标签注册监听，第 208 行移除监听。这为「任务启动后还会收到事件」提供了可查的实现例子。该版本由社区维护。[固定版本源码，第 77–91 行](https://github.com/dahlgrenmartin/ActionRPGV5/blob/501e6034c28dfb6d6961754630d9f8221345cf75/Source/ActionRPG/Private/Abilities/RPGAbilityTask_PlayMontageAndWaitForEvent.cpp#L77-L91) · [同文件，第 131 行](https://github.com/dahlgrenmartin/ActionRPGV5/blob/501e6034c28dfb6d6961754630d9f8221345cf75/Source/ActionRPG/Private/Abilities/RPGAbilityTask_PlayMontageAndWaitForEvent.cpp#L131)

## 个人推断与建议文案

| 玩家所在位置 | 优先显示 | 展开后显示或发生的事 |
|---|---|---|
| 空白画布，或「接一段」 | 抬手放出光球 / 腾空放出追光 | 卡片用一句话说明动作、飞行物和路线。选中后生成一个可取消的候选。 |
| 已选中一段的路线 | 追着目标飞 / 飞出去再回来 | 在路线详情选择目标、调整速度。 |
| 上一段右侧出口 | 出手时接招 / 命中后接招 / 落空后接招 / 状态生效后接招 / 收招后接招 | 连到下一段入口。命中指首次碰到可命中的目标，生效需达到状态条件。 |
| 选中连线 | 隔多久接招 | 等待以秒计，从触发时刻算。是否允许同时播放会影响真正起播时刻。 |
| 调整动作时间 | 多久出手 / 多久收招 / 每枚隔多久 | 调整预定时点或区间，按工程 fps 回看。导入动作的长度由裁剪区间和速度决定。 |
| 回看命中 | 在第几帧碰到谁 | 从采样事件显示作品帧和目标 ID，作为只读回看信息。可以选中该段再改动作。 |

「命中后接招」和「状态生效后接招」都应能搜到。例如一次接触已经发生，但层数还没叠满，后者就应继续等。短文案属于本项目的设计建议，其可理解性尚待玩家试用。上述公开材料仅能说明对应版本、页面或演讲中展示的行为。

## 来源与使用

表格为中文归纳，程序、词表和测试由本模块编写。玩家提供的两段真实创作与追改在使用说明中注明，预览验收措辞为本项目据此拟定。第三方图像、录像、代码和人物只通过来源链接供核对，相关权利归各自作者和发布方。[玩家原话与入口文案](./README.md#玩家怎么描述这招)
