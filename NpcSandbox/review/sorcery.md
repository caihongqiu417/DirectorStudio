# 掌心流光与落地余波

参考 [Riot 官方《Here, Tomorrow》](https://www.leagueoflegends.com/en-us/news/media/here-tomorrow/) 的[剧照与 The Line 制作说明](https://www.awn.com/news/line-riot-games-partner-league-legends-music-video)，以及[王者荣耀海月预告剧照](https://www.superpixel.com/article/216983/honor-kings-releases-trailer-new-character-haiyue)。本次查看了公开画面和制作资料，未完整播放两部原片。取用的设计原则是让主体和环境有明度差、让手势带动发光、用少量高亮碎片指示运动方向。三段卷曲符纹、金色嵌线、流丝、飞散石屑和贴地波纹均为程序绘制，无外部贴图或角色依赖。

## 接口

在 Three.js 客户端创建一次 `const update=sorcery(scene,glow)`。glow 使用工作台 `atmosphere(scene)` 提供的径向透明纹理。每次姿态和走位更新后、绘制前调用 `update(state)`，停播或无技能调用 `update(null)`。参数如下。

| 字段 | 含义 |
| --- | --- |
| time、elapsed、duration | 全局时间、本镜局部时间、本镜时长，均为秒 |
| release、arrival | 相对本镜起点的出手、到达时刻，单位秒 |
| origin、hand、to | 出手时冻结的手部挂点、当前手部挂点、抵达位置，均为右手系、Y 向上的世界米制 Vector3 |
| kind | ready 轻微蓄光，charge 蓄力，cast 发出，drive 走位起尘，brace 偏转，evade 掠过，impact 单独冲击 |
| from、stepping | drive 取当前演员脚点和实际步伐状态。落脚时间与动作共用 driveContacts，走位没有手部光效 |
| hit | 由宿主提供命中结果。落空继续飞行，不触发地面波纹和碎屑。闪身始终按掠过表现 |
| color、seed | 主色 0xRRGGBB 和整数种子 |

地面按预览舞台平面 Y=0 处理。碎屑遵循重力并在地面弹跳一次，不会改写场景碰撞或宿主命中。舞台波纹只用于视觉反馈。流丝与微粒各一个绘制批次，碎石使用实例化网格。灯光影响真实材质，强度归零后仍留在场景，避免反复切换灯光数量。

## 独立复核

在 NpcSandbox 下执行 `node review/sorcery.mjs --movie`。需安装开发依赖、桌面 Chrome 和 FFmpeg。脚本自启独立的 47976 端口，使用 Chromium SwiftShader 软件渲染，结束后关闭服务。可用 NPC_OUT 设定输出目录，NPC_SPREAD 设定两人站距倍数，NPC_SORCERY_PORT 修改复测端口。默认输出到临时目录下的 NpcSorcery。

复测取《回信》第四镜既有演员，从掌根测量出手点，固定全身机位，单独设定第 17 帧发出、第 23 帧到达。只检查特效时序，未采用游戏技能运行时。两版分别用 1.0 和 1.28 倍站距。第二版缓存 672 × 378 的 48 帧无声片段，按 30 fps 播完 1.6 秒，Chromium 记录 48 帧、丢帧 0。第 12 帧看掌前收束，第 21 帧看三股流丝，第 26 帧检查飞散与贴地光，第 31 帧检查石屑与余波。七种状态、反面取样、跳回同帧、换种子、命中与落空、关闭特效均已复测。双人机位景深会柔化背景前的细线，固定机位原图可看清轮廓。
