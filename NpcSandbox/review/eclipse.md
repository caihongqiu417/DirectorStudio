# 四人战斗的两次实拍

[《破阵》](eclipse.mp4) · [第 10 镜换一次结果](eclipse-branch.mp4) · [《夺擂》](eclipse-ai.mp4)

## 哪些是人安排的

《破阵》使用[指定的 12 镜、四句对白和九个预演结果](../examples/eclipse.json)。霜翎第一次扑击被挡住，星璃挨了紫雷，回头看见灵线。台词交代两人的分工，后半段靠行动收尾。人物由片场现有的两套基础骨架、四套造型和程序动作驱动，使用原创布景、招式和配乐。四人各用一条 Qwen3-TTS 预置声线。第 10 镜落空时，仍有灵线的烬罗能挡住最后一击。游戏里一旦给出实际接触记录，宿主结果优先。

《夺擂》只给[设定、两队四人、目标、可用招式和时长](../examples/eclipse-ai.json)，没有指定动作顺序、命中结果或台词。Qwen3.5-9B 按受限格式安排每次出手，再按角色目的改写台词。程序处理同一终结招重复、护阵、击倒时刻、对白去重与角色喊自己名字的问题。第一次生成连续两次相同的收招。现版第 8 镜是一记被挡住的紫雷，第 9 镜才跃起收尾。审校出现的自我呼喊被剔除，保留两句。AI 仍会把人物关系、方位或动机说错。可先看分镜，再挑一镜重拍。

本机使用 RTX 5070 Ti Laptop、llama.cpp Vulkan0 与 Qwen3-TTS 0.6B CustomVoice。CPU 调度繁忙时第一次 9B 请求在十五分钟超时，独占本轮推理时设置 `NPC_WRITER_DEVICE=Vulkan0` 后跑通。最终《夺擂》编排约 14.2 秒、语音约 38.2 秒，另需缓存画面。数值取自[这次生成的工程](../examples/eclipse-ai.take.json)，随模型、机器和并行负载变化。可用 `llama-server --list-devices` 查看本机支持的设备，默认沿用配置。播放已有作品无需推理设备。

## 怎么试

打开空白设定，填入剧情，用「＋ 补充信息」加一条限制。选择阵营和护阵者。填入《破阵》可检查已指定的 12 镜，用「放开分镜」交给模型重新编排。点「看成片」会打开所选的成片工程，已有修改请先保存。片场能显示二至四人，SDK 支持二至八人。每次生成六至十二镜。选中技能镜可改预演结果、腾空和命中后击倒。这些改动保留原声。

| 作品帧，从 0 计 | 预期画面 |
| --- | --- |
| 38、98、208 | 首招闪开、寒潮被金身挡住、星璃受击 |
| 444、504、564 | 霜翎挡住进攻，后排两次错身避开 |
| 582 至 645 | 星璃改用跃击。第 625 帧接触玄烛，灵线随后消散。改成落空可保住灵线 |
| 701 至 796 | 霜翎再度起势，约第 733 帧出手，745 帧击中。对照版本此时格挡 |

工作台实测从空白修改设定、加备注、分配护阵者，换队后清除失效引用。导入作品，修改第 10 镜，保存[落空工程](eclipse-miss.npc.json)，撤销并切换腾空和击倒，再保存重开。12 镜各自的 PCM 保持一致。[界面记录](final-eclipse/arc-ui.json)

先看[固定全身](eclipse-wide.mp4)，再看[反面](eclipse-reverse.mp4)与[初始间距调为 1.22 倍](eclipse-spacing.mp4)。[固定机位分屏](eclipse-branch-wide.mp4)两边都是第 582 至 796 帧、原速、同一视角。成片机位分屏会根据受击或护阵格挡选反应镜头。分屏左声道来自左片，右声道来自右片。预演结果已指定，间距变化不会代替游戏碰撞判定。

脚部检查采样四名演员最终蒙皮。106 段按排步定义的支撑中，追踪的鞋底点最大水平漂移小于 0.001 毫米，鞋底高度与平面最大偏差 0.255 毫米。四次跃击峰值帧为 85、432、612、732，较低一只脚离地约 0.84 米。[姿态记录](final-eclipse/summary.json)仅验证预演骨架、蒙皮和平地，无法评价肌肉发力。法术接触按舞台或宿主事件计时。服装、表情、手势变化和动态布料还有提升空间。

两部成片为 1280 × 720、30 fps，实测检查见[破阵](final-eclipse/eclipse-checks.json)及[夺擂](final-eclipse/eclipse-ai-checks.json)。检查固定全身机位跳回相同帧时每个颜色通道的最大差异为 1/255。导出逐帧缓存，首轮解码和高负载仍可能掉帧。开发机上可查[播放复核](final-eclipse/checkout.json)。

## 复现

源码目录安装依赖并启动本地服务。以下在另一终端执行。录制脚本用 Chrome、Playwright 和 FFmpeg。分屏默认使用 Windows 微软雅黑，可通过 NPC_FONT 指定其他字体。引擎接入参见 [SDK 说明](../docs/SDK.md)。

```powershell
$env:NPC_OUT = Join-Path $env:TEMP 'NpcBattleReview'
node --test tests/*.test.mjs
node review/check-standalone.mjs
node review/arc-ui.mjs
node review/battle-poses.mjs examples/eclipse.take.json "$env:NPC_OUT/poses"
node review/run.mjs examples/eclipse.take.json wide reverse spacing
node review/playback.mjs eclipse-wide eclipse-reverse eclipse-spacing
node review/branch.mjs
node review/verify-film.mjs examples/eclipse.take.json
node review/checkout.mjs eclipse eclipse-ai
```

配置本地模型后，运行 `node review/battle-auto.mjs` 可以重新生成《夺擂》。运行 `node review/eclipse.mjs` 可按原分镜重新合成《破阵》。两者都写入 NPC_OUT，保留原文件。模型采样与语音长度可能改变总帧数。
