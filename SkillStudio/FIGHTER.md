# 星织 · 普攻和战士连招

[观看 51 秒操作录屏](C:/Users/26349/Documents/SkillStudioDev/fighter/howto/guide.mp4) · [听原速实录](C:/Users/26349/Documents/SkillStudioDev/fighter/r3/近战连招.mp4)

打开「技能蓝图」从空工程试下面两种玩法。两种都只有动作、范围、受击与画面声音反馈，不扣血。

1. 说“普攻接重击”。点第二张卡片的标题，再点「接普攻」。试放时重击会在第一段尚未完全收回时起势。把第一段「接招」从 0.49 改成 0.63，可以让两下之间停久一点。点「退一步」对比，再「采用」和「保存」。[继续改这版](examples/12-basic-combo.skillproject)
2. 说“突进到对手身边，普攻，接上挑击飞，落地再接强化普攻”。点「演出」看全段。把击飞节点的时长从 0.68 秒改成 1.25 秒，最后的强化普攻会随落地推迟。把对手移远再试，观察蓝图下方的命中记录。可以分别打开[原站位](examples/13-fighter.skillproject)和[远站位](examples/14-fighter-miss.skillproject)。
3. 试试“两下普攻接横扫，最后一下强化普攻”。选一段以后可补一句“第二下快一点”。也可以从「加节点」单独加入普攻、重击、上挑、强化普攻、横扫，手动连接。空工程直接试近战时自动把施法者移到对手身前，已有工程可以点「贴身试」。选择「放弃」可取消本次候选。

## 观察与复现

| 本机操作 | 可核对的结果 |
|---|---|
| [改接招](C:/Users/26349/Documents/SkillStudioDev/fighter/r3/late.json) | 第二招起势从 0.49 秒变为 0.63 秒，第三招随之前移或后移。第一下出手仍是 0.35 秒。 |
| [中间插入普攻](C:/Users/26349/Documents/SkillStudioDev/fighter/r3/insert.json) | 原来的重击和最后一次普攻仍在。四段起势为 0、0.49、0.93、1.73 秒。回退还原原图。 |
| [近处](C:/Users/26349/Documents/SkillStudioDev/fighter/r3/dash.json) | 起手为第 0 帧。每秒 30 帧，2 号角色在第 23、39、72 帧首次出现各次接触。上挑在 1.29 秒触发击飞，1.97 秒落地，强化普攻 1.99 秒起势。 |
| [远处](C:/Users/26349/Documents/SkillStudioDev/fighter/r3/miss.json) | 两名对手的 X 坐标同时加 4 米。前冲受最大距离限制，普攻与上挑都落空，击飞和强化普攻都不触发。 |
| [姿态与脚步](C:/Users/26349/Documents/SkillStudioDev/fighter/melee-bones.json) | 120 Hz 下检查 25 种接招。混合后重采鞋底，把混合期间的最大鞋底高度误差从 15.97 毫米降至 2.87 毫米。 |
| [原速解码](C:/Users/26349/Documents/SkillStudioDev/fighter/r3/playback.json) | 初次并行测试曾有解码掉帧和超时。复测所有片段通过，合辑每秒 30 帧，时长 7.8 秒，234 帧全部解码。录屏教程为带字幕的无声操作记录。 |

[素排](C:/Users/26349/Documents/SkillStudioDev/fighter/r3/素排.mp4) · [全身](C:/Users/26349/Documents/SkillStudioDev/fighter/r3/全身.mp4) · [反面](C:/Users/26349/Documents/SkillStudioDev/fighter/r3/反面.mp4) · [演出](C:/Users/26349/Documents/SkillStudioDev/fighter/r3/演出.mp4)

第一次录制时，普攻在两帧之间出手。第 23 帧的发光末端采样点已偏离受击方表面约 13.3 厘米。调整停距、动作采样和受击开始画格后，三次反馈画格的采样点到对方蒙皮三角面的最近距离约 0.18、2.94、0.19 厘米。上挑时角色已在上升。这里量的是单个采样点与可见网格的无符号距离，不能换算成穿透深度。判定采用范围和角色体积。近战蓝图预演按事先安排好的顺序播放，不含按键缓冲、实时追敌和完整对战规则。

## 开发者入口

[SDK](sdk/README.md) · [创作解析](sdk/fighter.ts) · [接招时间与停距](sdk/combat.ts) · [实际事件编排](sdk/kit.ts) · [独立调用](examples/fighter.mjs)

参考了 [LoL Wiki 的普攻计时说明](https://wiki.leagueoflegends.com/en-us/Basic_Attack) 和 [Epic 的分段动画与衔接](https://dev.epicgames.com/documentation/unreal-engine/animation-montage-in-unreal-engine?lang=en-US)。这里将出手、允许接下一段、完全收势区分开来。重击与强化普攻有独立的动作、视觉和声音，具体时机由本项目的可编辑参数决定。没有实现其他游戏全部英雄的攻速公式或被动规则。

在 SkillStudio 目录执行。浏览器回归使用本机 Chrome，需要 ffmpeg 和 ffprobe。保留已在运行的服务时直接在另一个终端执行测试。

```powershell
npm run check
npm test
npm run build:sdk
node dist/sdk-package/examples/fighter.mjs
$env:SKILL_PORT='48938'
npm run build
npm start
```

```powershell
$env:SKILL_PORT='48938'
node tests/fighter-guide.mjs
node tests/fighter-ui.mjs
```

将 `node tests/fighter-ui.mjs` 打印的目录传给 `node tests/vfx-playback.mjs` 可复测原速播放。
