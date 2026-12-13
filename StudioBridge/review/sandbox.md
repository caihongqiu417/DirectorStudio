# 月桥沙盒联调复核

2026-12-13。本次用同一份原片验证月桥默认导入、单镜重拍和三端播放。原工程未修改。两份星织工程的动作时长不同，结果分别列出。

## 可复现的双人片段

在 `NpcSandbox` 运行 `node examples/engine.mjs` 可离线检查六镜调度。此例加载 `letter.take.json`，技能在第 231 帧开始。下面的跨模块对照使用另一版[《回信》工程](../../NpcSandbox/examples/moonlight.take.json)，在[月桥工作台](../../NpcSandbox/README.md)点「打开作品」可继续修改。其[原速影片](../../NpcSandbox/review/Moonbridge.mp4)使用月桥的舞台效果。

| 《回信》，30 fps、从第 0 帧计 | 第 4 镜起帧 / 占用 | 第 5、6 镜起帧 | 总帧数 |
| --- | --- | --- | --- |
| 原作 | 235 / 48 | 283、357 | 437 |
| [01-flight](../../SkillStudio/examples/01-flight.skillproject) 默认导入，SDK 实测 | 235 / 62 | 297、371 | 451 |
| [02-linked](../../SkillStudio/examples/02-linked.skillproject) 工作台保存件复核 | 235 / 60 | 295、369 | 449 |

**旧故障**　早期只相加起势和收势，01、02、03、06、07 号工程各有一项时长偏差。01-flight 旧值 1.70 秒造成第 4 镜少排 11 帧。只改镜头技能还会留下旧的指定动作。

**修正后复测**　直接将原始工程交给[月桥技能目录](../../NpcSandbox/sdk/catalog.mjs)的 `skillCatalog`。7 份工程的 11 项时长与星织 [actionDuration](../../SkillStudio/sdk/document.ts) 全部一致。用 `mergeSkillCatalog` 合并原作与 01-flight，再调用 [revise](../../NpcSandbox/sdk/index.mjs) 仅替换第 4 镜技能，保留台词和机位。未手改时长或指定动作。序列化重开后第 4 镜的 `pin.action` 和 `cue.skill` 同步，另两项指定动作、六镜台词与 PCM 原样保留。01-flight 连发占用 2.05 秒。

**宿主采样**　[造境](../../MapStudio/sdk/index.ts) 空图种子 347，丘陵起伏 3 米。导航标记按 XZ 设置，演员 a 绑定实体 1，站在 [1, 2]，挂点高于脚底 1 米。演员 b 绑定实体 2。用 [StudioBridge](../index.mjs) 和星织 WASM 逐帧采样 01-flight。b 在 [4, 2] 时，第 259 帧出手、第 274 帧首次接触实体 2。只将 b 改到 [32, 2]，第 259 帧仍出手，全片无接触。普通采样与 `buildSequence` 结果一致。两次均使用固定站位，未测动画挂点、视口或真实播放帧率。

**工作台接入**　[导入和重拍按钮](../../NpcSandbox/app/main.mjs)调用同一组目录函数，选招暂存，重拍时将合并目录发给 [`/api/revise`](../../NpcSandbox/server.mjs)。已核对[工作台验收记录](../../NpcSandbox/review/skill-audit.md)和实际保存的 02-linked 作品，指定动作与技能一致，六段 PCM 与原片相同。本轮未重录浏览器。该组合另有[三端回归](../joint.test.mts)。[月桥视口](../../NpcSandbox/app/film.mjs)仍使用舞台效果，精确接触由宿主判定。

## 验收边界

本次在 `NpcSandbox` 运行 `node --test tests/core.test.mjs tests/readback.test.mjs tests/catalog.test.mjs`，17 项通过。此前八份 `examples/*.take.json` 均通过 `validate`。

新一轮还需把可换装演员和[双人编舞](../../NpcSandbox/app/kinetics.mjs)接入同一作品，换剧情与站位后看固定全身、反面和成片机位的原速演出。已有排镜与音频数据不能证明这一轮的动作与镜头质量。

| 分工 | 已有证据与待复核内容 |
| --- | --- |
| 模型选型、对白审查、编剧 | [实测记录](../../NpcSandbox/review/writer.md)区分原生成和人工改稿。月桥剧情的揭晓时机、结尾仍缺通过记录。 |
| 演员资产、脚底修正 | [角色来源](../../NpcSandbox/app/humans/Harbor-CREDITS.md)与[支撑脚数据](../../NpcSandbox/review/feet.json)可查。平地测量不能证明坡地蒙皮接触。 |
| 配音 | 《回信》内嵌预制音频，本轮只验证重排复用，未重新推理。 |
| Unity 和技能工作台 | [Unity](../../NpcSandbox/adapters/Unity/README.md)与[技能适配包](../../NpcSandbox/adapters/SkillStudio/README.md)面向 Cinematic Director 工作台，仍需用游戏内演员核验声画。 |
| Unreal | [插件复测](../../NpcSandbox/adapters/Unreal/NpcStage/README.md)使用 NullRHI、NoSound。解码和调度通过记录不覆盖引擎内听音、角色动画和 HTTP 生成。 |
