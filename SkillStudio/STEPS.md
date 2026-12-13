# 星织 · 把一招打开改

在星织工作台点「技能蓝图」。可以先写一句话，也可以从空白点第一段。普攻、技能、大招决定如何调用作品。角色换了，仍可用相同的节点来编排。这里的命中只触发表演和效果。

## 先做一招只在打空时才补的普攻

1. 从空白点「普攻 → 重击 → 普攻」。先看完整动作，点「采用」。
2. 点第二段重击的「展开」。在「近战范围」输入 0.5 米。选「试放本招」看这一段。
3. 从「落空」右侧的橙点拖到「接第3段」左端。用「试放整图」看结果。退一步、重做，检查线的起点，采用后保存工程。
4. 新建空工程，再打开刚才的文件。第二段范围改为 2 米，保持其他设置。再放整图，能打到对方时就不补最后一下了。
5. 想换成命中才接，改连线的「触发时机」和等待秒数。要从头接另一种招式，点一个触发节点，在「接到」中新建一段或选择已有的独立入口。

实测双方间距 1.58 米。小范围时整图第三段从 1.29 秒开始，扩大后只播两段。另从重击开始试放，改成命中等 0.6 秒后接招，下一段从 1.15 秒开始。配套视频「蓝图操作」为真实工作台录制，附操作提示，无声，时长 37.53 秒。

## 改动作，不动原有条件

展开内建近战挥击，选「步法」。可以让角色自动换步，原地出手，或者让指定一只脚迈出去。步幅可从 0.4 倍改到 1.1 倍。也可以选中那一段，说“这下换左脚迈出”。实测重新打开后只改了第二段的脚，之前调好的 0.7 倍步幅也保留了。

「三种步法」同机位对照只改变中间重击的步法。为便于观察，三版最后一招都固定右脚迈出。第 11、32、48 帧接触的时刻一致。需要角色真的走到别处时，在蓝图上加位移，步幅本身不改变角色的逻辑位置、判定距离或触发时刻。

| 从示例工程打开 | 可尝试的修改 |
| --- | --- |
| 22-chain-footwork | 只改中间那一下的脚步，再把动作换到其他入口 |
| 23-miss-branch 和 24-hit-branch | 同一条落空连线，比较 0.5 米与 2 米 |
| 25-cross-graph | 冰球生效后突进，再横扫。改飞行速度或把后续换掉 |
| 26-chase | 从“突进，普攻，穿身，上挑击飞，落地再接强化普攻，回位”生成。试着断开最后一段，观察角色停在哪儿 |

示例 25 在工作台从状态生效处接入新位移，再接新范围动作。实际突进开始于 1.1585 秒，横扫开始于 1.5785 秒。单改飞行速度时，第 30 帧弹体进度由 23.6% 变为 47.2%。示例 26 有七个节点，接触帧为 23、57、90，最后回到起点。视频中的帧均从 0 开始，作品每秒 30 帧。

## 图上的线和实际数据

- 彩色条件线记录出手、收势、命中、落空或状态生效后接什么，也可设置等待。当前工程最多 16 段，每段一个上游，不接环。多个后续可以从同一段分出。
- 灰色虚线说明这招现有字段的关系，不能任意重接。按实际内容展示目标、动作、范围、步法、轨迹、外观、声音、镜头等。镜头可改已有关键帧。这里还没有逐骨骼或逐粒子模块的自由连线。
- 内建挥击可换步，自带动画和旋转沿用自身腿部轨迹。自动步序会参考持物侧和上次落脚，被动触发不会抢走一步。后续为自动步法时，改前一步可能影响下一步的选脚，可手动固定。
- 便携包未附私有配置和云模型密钥。以上口语、图编辑和重开用本地能力验证，任意自然语言或任意草图的理解还没有覆盖。
- [SDK 说明](sdk/README.md) 记录了调用方式。引擎无关的 [planSteps](sdk/performance.ts) 从实际播放序列生成步序，混合的两段动作使用同一帧的结果。由宿主按角色骨架解算骨盆、腿与躯干。[attachNode](sdk/board.ts) 把新增和连接合为一次候选修改。工作台在 [单招视图](app/skillParts.tsx) 展开原始字段，采用后仍保留可编辑工程。实现不按英雄、职业、示例编号分流。

## 动作对照与依据

先按完整表演看移动、蓄力、出手和收势，再逐帧检查问题。参考 [Animation Mentor 的审片方法](https://content.animationmentor.com/pdfs/AnimationMentor_TipsTricks_EveryAnimator.pdf#page=45) 和 [Epic 动画回放调试](https://dev.epicgames.com/documentation/en-us/unreal-engine/animation-rewind-debugger-in-unreal-engine)。下列时间是各自公开片段的播放器位置，仅记录可见动作，远景中看不清的脚底压力不作推断。验收包不含外部游戏素材。

| 参考演示 | 画面观察 |
| --- | --- |
| 王者荣耀 [狂铁](https://pvp.qq.com/v/detail.shtml?G_Biz=18&tid=246733) 和 [夏洛特](https://pvp.qq.com/v/detail.shtml?G_Biz=18&tid=661353) | 狂铁 1:49.80 低身接近，1:50.12–1:50.32 前进减速时肩带已经回引，1:50.40–1:51.00 压低身体，接着过渡到下一段。夏洛特 1:59.32–1:59.56 双脚拉开，1:59.40 有接触反馈，身体仍向另一侧跟到 2:00.08。 |
| 英雄联盟 [锐雯](https://www.leagueoflegends.com/en-us/champions/riven/) 的[技能短片](https://lol.dyn.riotcdn.net/x/videos/champion-abilities/0092/ability_0092_Q1.mp4) | 1.25–1.50 秒及 2.50–2.75 秒身体随动作前进，3.90–4.10 秒腾空翻转，约 4.25 秒落地。连续动作的高低和方向有变化。 |
| Dota 2 [Dawnbreaker](https://www.dota2.com/hero/dawnbreaker) 的 [Luminosity](https://cdn.steamstatic.com/apps/dota2/videos/dota_react/abilities/dawnbreaker/dawnbreaker_luminosity.mp4) 和 [Starbreaker](https://cdn.steamstatic.com/apps/dota2/videos/dota_react/abilities/dawnbreaker/dawnbreaker_fire_wreath.mp4) | 前者地面圈基本没动，0.90–1.05 秒身体下探，1.50–1.80 秒转回，1.95–2.10 秒再次前压，2.70–3.15 秒转向。后者在 0.70–2.40 秒内真的改变位置，腾空后低身落地。 |

因此把角色在支撑脚之间换重心、角色在场地上的位移、技能生效范围分别编排。先看「动作对照」固定全身、关效果的同段原速，再看「墨色连招」「穿身追击」和反面机位。实测生成和编辑均在工作台执行，接触由实际运行时报告。

| 相同工程、相同机位 | 上一版 | 本轮 |
| --- | --- | --- |
| 示例 15 第 13–99 帧完整交替落步次数 | 0 | 2 |
| 同段左踝相对段首的最大水平位移 | 1.68 厘米 | 43.17 厘米 |
| 同段髋部沿前向的活动跨度 | 50.79 厘米 | 73.98 厘米 |
| 示例 15 接触帧 | 24、40、73 | 24、40、73 |
| 示例 16 和 17 接触帧 | 21、42 和 21、38 | 21、42 和 21、38 |

示例 15 依次可见右、左、右迈步。示例 16 和 17 各有一次交替。三套原稿逻辑位置不变。第 13–99 帧中，最长低运动时段仍有 467 毫秒，包含末尾待机。重做了返回时的衔接，回位样本第 59 到 60 帧的左踝水平跳变从迭代中的 81.39 厘米降到 2.28 厘米。

脚踝轨迹只能说明动作位置。另在一副实际蒙皮上以 120 Hz 检查鞋底，左右持物各测 1.58 米和 5 米，分别命中三次和零次。记录的支撑窗口最大水平漂移 2.89 毫米，动作中鞋底最大离地误差 4.64 毫米，待机左鞋约 6.5 毫米。六副骨架的关节测试不等同于六副鞋底都通过同样的蒙皮检查。

第 40 帧上挑是范围触发，发光端与目标可见表面仍可相距约 4.1 厘米。不能把运行时命中当作表面贴合。另修复展开蓝图时视口尺寸改变造成的短暂空白。复录逐帧筛查未发现原来的空白。另一次 RenderDoc 抓帧没有命中原故障帧，多重采样目标也缺少像素历史，因此以工作台前后录像作为这项判断的依据。

## 复现

在 SkillStudio 目录安装项目依赖，使用 Windows、Chrome、FFmpeg 与项目指定的 Node 环境。在第一个 PowerShell 窗口启动工作台，端口可换成未占用的值。

```powershell
npm run build
$env:SKILL_PORT='48938'
node server/start.mjs
```

另开窗口运行以下检查。每轮另建输出目录。打开 GUIDE 可附录真实操作。录屏和回放分开检查，录制过程本身不用于判定实时帧率。

```powershell
npm run check
node --import tsx --test --test-concurrency=3 tests/*.test.ts contrib/facing/facing.test.ts contrib/traverse/*.test.ts contrib/slotintent/test.ts contrib/slotintent/sdk.test.ts contrib/inputqueue/inputqueue.test.ts
npm run build:sdk
node tests/extend-projects.mjs
node --test --test-concurrency=2 tests/sdk-score.mjs tests/sdk-extensions.mjs tests/loadout-smoke.mjs
$env:SKILL_PORT='48938'
$base = Join-Path $env:TEMP ("SkillStudio-" + [guid]::NewGuid())
foreach ($name in 'parts-ui','footwork-ui','step-ui') {
  $env:STUDY = Join-Path $base $name
  $env:GUIDE = if ($name -eq 'parts-ui') {'1'} else {'0'}
  node "tests/$name.mjs"
}
```

「记录」内附上一版和本轮的逐帧轨迹。将解压后的「记录」完整路径放到 `$dir`，可用 `node tests/step-review.mjs "$dir/before/guard-default.json" "$dir/after/guard-default.json"` 重新计算。重新录制三组历史对照的 `tests/drive-ui.mjs` 还需本机 Documents/SkillStudioDev/loadout/review 的原始审片资料。固定机位、反面、演出及剪辑共计 31 段回放，含教程和步法对照，浏览器按 1 倍速播放 4105 帧，记录丢帧为零。验收包选取其中一部分，声音没有单独做主观听评。

本轮类型检查、355 项回归、9 项 SDK 和独立安装检查通过。用便携包内服务重新执行 parts-ui、footwork-ui、drive-ui、step-ui 均通过。六份逐帧动作数据与录制时逐字节相同。工作台验收和无界面 SDK 检查分开执行。

另用 extend-projects.mjs 读取 26 个内置工程，并用独立安装的 SDK 读取验收包里 20 个工程，两组有重合。所有招名临时改为“段 1、段 2……”后，逐个核对时长、出招顺序与时刻、接触和每帧步序。每份再从另一份工程取一个飞行技能，接在最后一次主动动作结束后 0.13 秒，序列化再读取，确认新段确实播出，原稿不变。带导入动作的节点须同时复制 motions 内对应文件，保留原裁剪窗口。跨工程借用由 SDK 脚本执行，界面的「接到」目前限当前工程和新建段。

验收包内提供此脚本与独立 SDK 包。在解压后的「换步与蓝图」目录内，有 Node 及 npm 时可执行以下两行。

```powershell
npm install --no-save --ignore-scripts ./skillstudio-sdk-0.1.0.tgz
node extend-projects.mjs ./可编辑工程 --installed
```
