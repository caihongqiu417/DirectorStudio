# 电影版配乐与动作声音

[score.mjs](../app/score.mjs) 的 `score(take,{music:true,effects:true})` 在客户端按整部作品离线合成。返回单声道、24 kHz、长度为 `Math.round(take.frames / take.fps * 24000)` 的 Float32Array，不含人声。两个开关均可省略。[audio.mjs](../app/audio.mjs) 在电影模式下加入作品已有的对白，按实际 PCM 区间降低伴奏，保留片尾淡出。

弦部和无词元音使用独立的谐波表、音准偏移、揉弦与弓速变化。低鼓用几组短促下滑的共振频率，钟音保留低阶拍频和较短的高音衰减。乐句按 3+3+2 分组，旋律和室内回声跨镜延续。最后一次明确命中或格挡后回到对白时，低钟接替乐队，给台词留出空间。以上音色、音乐、环境风声和动作声全部由代码生成，未打包第三方录音。

技能按每镜的 release 和 arrival 秒数触发。落空只有掠过声，未知结果不合成撞击。格挡用短促的共鸣，命中带有较长的低频衰减。走近只给实际移动的演员安排衣料与脚步，和 [director.mjs](../sdk/director.mjs) 共用 driveContacts。重新排演员或改变镜头时长后，重新合成即可。

## 复测

在 NpcSandbox 下运行以下命令。脚本默认把 WAV 写到系统临时目录的 NpcSorcery/audio。每次会输出配乐、环境和拟音、合成声底、工作台含对白的最终混音。

```powershell
$env:NPC_OUT = Join-Path $env:TEMP 'NpcSorcery/storm'
node review/score.mjs examples/storm.take.json
$env:NPC_OUT = Join-Path $env:TEMP 'NpcSorcery/afterbell'
node review/score.mjs examples/afterbell.take.json
```

| 复听作品 | 30 fps 总帧数 | 时长 | 含对白的绝对采样峰值 |
|---|---:|---:|---:|
| [storm](../examples/storm.take.json) | 463 | 15.433 秒 | 0.7430 |
| [afterbell](../examples/afterbell.take.json) | 326 | 10.867 秒 | 0.6096 |

两版都已完整复听。storm 第二镜约 4.437 秒出手，4.837 秒掠过。第三镜在 6.107 和 6.467 秒落脚。第四镜约 8.853 秒出手，9.253 秒格挡，9.947 秒钟响。对照测试覆盖同工程逐样本重跑、无声、射出后落空、未知结果、命中、格挡、抵达时刻超出镜头、两次落脚与走位不触发命中。这里的峰值为归一化后的绝对采样值，不代表响度或真峰值。
