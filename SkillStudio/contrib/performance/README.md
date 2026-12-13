# 星织动作精修

要试画面圈选和连续追改，请在 SkillStudio 目录执行 `node contrib/performance/hand-server.mjs`，打开 [本地复核页](http://127.0.0.1:49234/)。可直接打开 [painted.skillproject](painted.skillproject)，点「找回画过的地方」里的「手里的剑 · 第 21 帧」，圈住剑再勾出更长的轮廓。操作、原速对照、自动化命令和公共接线差异见 [持物追改复核](HAND.md)。本页独立运行，不占用主工作台入口。

## 供制作审片

先打开 [timing.skillproject](timing.skillproject)，选「回岚 · 轻盈流动」和「回岚 · 沉稳蓄势」，切到演出机位。前两招只改了名字、编号和发力幅度。先关特效看第 9–16 帧的扇面、承重腿和髋，再看第 27 帧出手与第 39 帧的余势。打开特效，选带「双层」的同一招。用 [miss.skillproject](miss.skillproject) 复看双方换位后落空。

在工作台「动作」中调发力幅度、释放位置、起势到出手和收势时间。点击「对比原版」「回到预览」后可采用或放弃。左右方向键逐帧，空格播放，播放速度可选半速。修改走现有 Session，工程保存后可重开。没有新增面板和工程字段。

[study.skillproject](study.skillproject) 依次演示羽扇横扫、月杖连发、双掌聚气和腾空。[swap.skillproject](swap.skillproject) 换施法者、换边、换手。四个都是标准 project@1 工程。单独给旧版工作台打开时使用旧版动作求值器，工程没有烘焙关节轨。

## 接线

```ts
import {enhancedMotion} from '../contrib/performance/index.js'
// motion/index.ts 的 rigActor 内，沿用已有的 standard 判定
const evaluate = standard ? enhancedMotion(model, joints) : kaykitPose
```

保持原有 `motion/ranger.ts` 文件。传入静止 GLB 和已绑定关节一次，返回的 `(p: Pose) => {grounded, lift, mix}` 在任意秒独立求值。右手系，Y 向上，本地 +Z 向前，米和秒。面向由宿主根节点决定。工作台把原始时间转换成逐发时间，施加原有上身幅度微调，贴地后读取掌心和 HeldProps。未改变角色实体坐标、技能事件、主入口之外的其他骨架或导入附件。

四种内置表演从原待机轨起步。髋部先移重心，胸廓、锁骨再跟进。下肢按实际骨长限制髋高，脚落稳后用同一蒙皮顶点修正水平误差。空中放开支撑约束，脚踝分开转动。上肢用肘弯方向、柔和伸展上限和相对腕姿求解，横扫在出手处拼接同速度的两段三次曲线。已有发力幅度在 0.5–1.5 倍内连续影响预备时长、下沉、抬手间距和松劲。首发秒与收势秒仍由玩家指定。

## 从 SkillStudio 目录复现

使用工程已有依赖。Windows、本机 Chrome、FFmpeg、Node.js 22.16+。测试入口只在内存中选择动作实现，录像入口临时使用回环端口 49234，按顺序运行。抠取贴图引用只发生在 Node 测量用 GLB 内存副本上，录像加载原模型。

```powershell
node node_modules/typescript/bin/tsc -p contrib/performance
node --test contrib/performance/performance.test.mjs
node --import tsx --test tests/motion.test.ts
node --import tsx contrib/performance/review.mjs edit
node --import tsx contrib/performance/timing.mjs
foreach ($variant in 'before','after') {
  node contrib/performance/measure.mjs $variant --trace
}
foreach ($shot in 'before','after','film','reverse','swap','timing-before','timing') {
  node --import tsx contrib/performance/review.mjs $shot
  node contrib/performance/play.mjs $shot
}
node contrib/performance/compare.mjs
node contrib/performance/play.mjs compare phrasing before-slow after-slow
node contrib/performance/audit.mjs
```

edit 使用空浏览器会话和真实工作台做手工新建、切换羽扇与横扫、按键调时、对比、采用和保存，再用可取消的候选扩成两份工程并在工作台重开核对。timing 从已交付工程派生节奏对照。生成物在用户文档下的 SkillStudioDev/contrib/performance。复拍读取本目录随附的四份工程，保留已交付样例不被脚本覆盖。排查某一帧可读同名 JSON，每段本地第 0 帧重新计时。FFmpeg 合屏使用 Windows 已安装的微软雅黑字体，不提供字体文件。

## 资料与授权

- 读了 [David Tart 审片清单，45–46 页](https://content.animationmentor.com/pdfs/AnimationMentor_TipsTricks_EveryAnimator.pdf#page=45)、[Maya Playblast](https://help.autodesk.com/cloudhelp/2024/ENU/Maya-Animation/files/GUID-1C6EDC8D-DA67-490E-81F1-1205336DEBD9.htm) 与 [Epic 回放调试](https://dev.epicgames.com/documentation/en-us/unreal-engine/animation-rewind-debugger-in-unreal-engine)。采用缓存视口每帧、原速回放、按帧号排查、从身体到末端修正和换机位复看。
- 读了 [ozz-animation 两段 IK 源码](https://github.com/guillaumeblanc/ozz-animation/blob/master/src/animation/runtime/ik_two_bone_job.cc) 的 SoftenTarget 和 ComputeMidJoint。借鉴接近伸展极限渐缓和余弦定理，使用 Three.js 向量自行推导关节位置和世界旋转，没有复制其 MIT 源代码。
- [Quaternius 动画库](https://quaternius.com/packs/universalanimationlibrary.html) 和本工程已有 [三位角色来源](../../public/actors/README.md)、[两位变体原件与摘要](../../public/actors/heroes-sources.json)、[巡守原件与摘要](../../public/actors/ranger-sources.json) 记录 CC0 来源。实际复用现有网格、蒙皮、待机和施法指骨轨，未改原件。旧版样片也使用原有 GLB。手持装饰来自工程 app/props.ts，特效和场地来自原工作台。新增的是程序化姿势、样例参数、测试和本机视口录像，无外部新资产。
- 读了 [职业美术团队访谈](https://www.uisdc.com/king-glory-art-interview) 关于气质主导设计的问答、[Riot 人物设计案例](https://www.leagueoflegends.com/en-us/news/dev/champion-insights-lillia/) 的性格出发点、[角色动画课程页面](https://www.riotgames.com/en/artedu/character-animation) 的姿势与间距说明和 [信息清晰度原则](https://www.leagueoflegends.com/en-us/news/dev/clarity-in-league/)。据此让同一人用一把扇子演两种性格，先看无特效身体，再看单层、双层和落空。两版保留相同风声音色设定，录像未混音。这是项目自定对照，未取用上述游戏的人物或技能资产。
