# 星织 · 从空白到一套连招

打开工作台，进入「技能蓝图」。[看 55 秒实际操作](C:/Users/26349/Documents/SkillStudioDev/loadout/guide/guide.mp4) 或 [看 10 秒有声结果](C:/Users/26349/Documents/SkillStudioDev/loadout/review/实测连招.mp4)。前者是无声屏幕录制，保留输入、渲染与保存的实际用时。后者将每一帧单独渲染后按 30 fps 播放。

## 从玩家的一句话开始

1. 点「试试自己配招」，或直接说「技能用穿身，普攻用普攻，大招用重击再回到原地」。点「生成蓝图」。
2. 在右侧依次点「穿身」「普攻」「重击再回到原地」。想多打一下，可以再点一次普攻。点顺序条上的小叉就能去掉一步。点「生成连招」。也可以说「先技能，再普攻，最后接大招」。
3. 选中生成的普攻，把「接招」从 0.49 秒改到 0.63 秒，听听差别。点连线可改成命中才接、挥空才接，或者等一会儿再接。点「退一步」可恢复。点「采用」再保存。
4. 打开刚保存的工程，默认从新连招开头播放。说「把大招换成上挑击飞」，再次点三招排顺序。最初的重击回位仍能独立播放。换绑前后可直接看 [第一份工程](C:/Users/26349/Documents/SkillStudioDev/loadout/guide/回到起点.skillproject) 和 [第二份工程](C:/Users/26349/Documents/SkillStudioDev/loadout/guide/上挑击飞.skillproject)。
5. 喜欢已有动作时，点选它的蓝图节点，打开「技能栏」，选「装入普攻」「装入技能」或「装入大招」。可多次选同一类。点击某行的「换入」，会保留该位置的编号。移出只解除引用，蓝图仍在。

每一个入口指向所选节点和它后面的分支。装到多个位置可以共用原稿。排成连招后，每次使用都会创建可编辑副本。单独改第二下不会改变第一下或原稿。多个同类入口同时存在时，直接点对应的招式名选择顺序。用玩家能看见的动作命名可以减少同名歧义。

## 工作台实测

全部从空白开始编辑，采用后保存工程并导出包，分别重开两种文件后取样。前三份工程均附在 Windows 版的「示例工程」中。帧号从 0 开始，接触取事件到达后的第一张作品帧。所有案例只输出动作、接触和效果。

| 可继续修改的工程 | 玩家编排 | 实测结果 |
| --- | --- | --- |
| [15 接近追击](examples/15-approach.skillproject) | 技能用突进，普攻用普攻，大招用上挑击飞，落地再接强化普攻 | 第 24、40、73 帧分别检测到普攻、上挑、追击。第 1.31 秒命中后开始击飞，2.01 秒追击起手。 |
| [16 穿身回位](examples/16-return.skillproject) | 技能用穿身，普攻用普攻，大招用重击再回到原地 | 0.35 秒普攻，0.84 秒接重击，1.99 秒回位。第 21、42 帧接触。 |
| [17 混用](examples/17-mixed.skillproject) | 复用穿身和普攻，把大招换成上挑击飞 | 原槽编号不变，撤销重做后再用鼠标排列，第 21、38 帧接触。 |
| [换位落空](C:/Users/26349/Documents/SkillStudioDev/loadout/review/miss.skillproject) | 只将第一份的两个对手沿 X 轴各移远 5 米 | 普攻和上挑挥空。接触为 0，不触发击飞或落地追击。 |

战士、刺客是上述两套样例的出发点。工程数据只写动作、目标、时机和入口，不需要职业、英雄、地图或键位。另用同一个远程光束入口替换两份普攻，均能命中 7 米外的目标。24 种绑定、24/30/60 fps 重开与回拖详见 [独立组合复核](contrib/slotcheck/RESULT.md)。

## 原速复核和修订

- 首次穿身按碰撞半径落位，角色离目标太近。第 21、42 帧虽然触发了范围接触，但可见表面采样间距约 444、442 毫米。改用下一段表演所需的间距，仍保留原来的选人走廊、位移距离上限和占位检查。相同帧的间距降为约 1.8、2.6 毫米。[第一次测量](C:/Users/26349/Documents/SkillStudioDev/loadout/r1/shadow.json) · [修订后](C:/Users/26349/Documents/SkillStudioDev/loadout/review/shadow.json)
- 角色在穿越早期开始回身，最后一段回位结束后转向对手。转身线给出了 [独立三联对照](contrib/facing/RESULT.md)。主工作台另外录了 [无特效全身](C:/Users/26349/Documents/SkillStudioDev/loadout/review/shadow-素排.mp4)、[反面](C:/Users/26349/Documents/SkillStudioDev/loadout/review/shadow-反面.mp4)、[带效果全身](C:/Users/26349/Documents/SkillStudioDev/loadout/review/shadow-全身.mp4) 和 [演出](C:/Users/26349/Documents/SkillStudioDev/loadout/review/shadow-演出.mp4)。
- 上挑两例在事件帧仍有约 31 至 33 毫米的表面间距。这里记录的是范围触发。上述采样不能证明两块蒙皮相交。穿身动作允许穿过角色，极短位移或落点受限时仍可能重叠。实时视口帧率取决于机器负载。
- 4 种情形各录 4 个机位或效果版本。并行构建时首次解码有丢帧。单独按 1 倍速复播 16 个片段，共 1,252 帧，丢帧为 0。[复播记录](C:/Users/26349/Documents/SkillStudioDev/loadout/review/playback.json)

## 接入与复现

[Lyra 的技能集合和输入标签](https://dev.epicgames.com/documentation/unreal-engine/abilities-in-lyra-in-unreal-engine?lang=en-US) 提供了把输入和技能实现分开的参考。星织用稳定入口编号处理绑定。基础代码在 [sdk](sdk/README.md)，主工作台在 [技能栏](app/slotRack.tsx) 和 [蓝图](app/blueprint.tsx)。[独立调用示例](examples/loadout.mjs) 使用公开入口、WASM 和世界坐标，宿主负责角色和绘图。

工作台生成的是预排连招。交互宿主可以另用 [createInputQueue](sdk/inputqueue.ts)，按输入的实际秒数记录按下、缓存和起手。已从安装包验证第 0.42 秒按下，在 0.49 秒接招，旧段仍可保留特效，只有新段控制姿态。[实际记录](C:/Users/26349/Documents/SkillStudioDev/loadout/queue-live.json) · [更多交互测试](contrib/inputqueue/RESULT.md)

在安装项目依赖的 SkillStudio 目录执行以下命令。录像另需 Chrome、FFmpeg、ffprobe 和 Windows 中文字体。

```powershell
npm run check
node --import tsx --test --test-concurrency=2 tests/*.test.ts contrib/facing/facing.test.ts contrib/traverse/*.test.ts contrib/slotintent/test.ts contrib/slotintent/sdk.test.ts contrib/inputqueue/inputqueue.test.ts
node --import tsx contrib/slotcheck/run.ts
npm run build:sdk
node --test tests/sdk-score.mjs tests/sdk-extensions.mjs tests/loadout-smoke.mjs
node tools/build.mjs
$env:SKILL_PORT='48938'
node server/start.mjs
```

另开终端，沿用相同端口。分开输出才能保留每轮对照。

```powershell
$env:SKILL_PORT='48938'
$root=Join-Path $HOME ('Documents/SkillStudioDev/check-'+(Get-Date -Format 'yyyyMMdd-HHmmss'))
$env:STUDY=Join-Path $root 'ui'
node tests/slots-ui.mjs
$env:STUDY=Join-Path $root 'guide'
node tests/slots-guide.mjs
$env:STUDY=Join-Path $root 'review'
node tests/loadout-ui.mjs
node tests/vfx-playback.mjs $env:STUDY
node tests/loadout-reel.mjs $env:STUDY
```

实测通过 [307 项源码检查](C:/Users/26349/Documents/SkillStudioDev/loadout/promoted.log)、[9 项独立包检查](C:/Users/26349/Documents/SkillStudioDev/loadout/package-final.log) 和 [7 步打包工作台检查](C:/Users/26349/Documents/SkillStudioDev/loadout/desktop-ui/report.json)。Windows 压缩包另完成 WebView2 启动、截图、保存和 17 个工程的检查。

当前每个工程最多 16 段，原稿和副本都占用段数，技能栏最多 16 项。需要只导出编好的副本时可用 projectSlots。多个主动结束分支需要先指定主线。口语装配有规则范围，无法凭任意描述生成全新骨骼动画。主工作台未接实战按键控制，宿主负责地图阻挡、贴地和交互输入。
