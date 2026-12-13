# 星织的动作、力度和墨色验收

## 在工作台试一遍

从空工程点「普攻 → 重击 → 普攻」，播完点「采用」。在蓝图里点中间的重击，打开「幅度与力度」，点一次「加大幅度」，再点一次「加重力度」。两项都显示 1.2×。关掉调节条，在描述里写“这一套特效改成黑紫色”，点「修改选中」。看完可以退一步、重做、采用和保存。重开后再点中间节点，只有这一招加大、加重，整套都用了墨色。

也可以直接打开示例 15 至 17，说“这一套动作幅度再大点，打得更重，特效改成黑紫色”。把其中一招换绑为普攻或大招，仍然沿用它自己的动作。示例 18 是整套加强的普攻接重击，19 是突进接上挑，20 是穿身后回位，21 是飞行体。它们来自工作台实际保存的文件。操作演示里只加强中间一招的工程另存。

## 看什么

先对照全身固定镜头，关掉特效。突进结束的第 13 帧值得回看。原版在第 12 到 13 帧之间持物末端只移动 0.96 厘米。相同工程用新版默认参数为 12.26 厘米，第 13 到 14 帧为 9.88 厘米。两版普攻都在第 24 帧接触。数据是世界空间位移，包含角色前进。新版第 10 到 16 帧右手相对角色逻辑位置的累计路程是 43.52 厘米。帧号从 0 开始，作品 30 帧每秒。再带特效和镜头看四段连招，比较命中与换位落空的声音。

| 原工程与追改 | 作品接触帧 | 接触时发光末端到对方蒙皮的距离 |
| --- | --- | --- |
| 突进、普攻、上挑、强化普攻 | 24、40、73 | 1.76、33.01、1.97 毫米 |
| 穿身、普攻、重击、回位 | 21、42 | 1.76、2.67 毫米 |
| 穿身、普攻、上挑 | 21、38 | 1.76、31.05 毫米 |
| 空工程普攻、重击、普攻 | 11、32、48 | 约 1.8、2.7、2.0 毫米 |
| 同一组三连，换到远处 | 无 | 三次出手均相距超过 3.8 米 |

这里记录的是单个末端到最终蒙皮三角面的无符号距离。上挑判定属于范围触发，不能据此宣称模型表面精确贴合。动作放大和色调切换没有改变触发帧。三连只调幅度时，持物末端全程路程从 13.71 米变为 14.88 米。这个数包含收势，作用范围没有扩大。

## 这次改了什么

- 参考 [Riot 的角色动画课程](https://www.riotgames.com/en/artedu/character-animation)检查关键姿势与节奏。通用挥击曲线和转体来自 `contrib/performance`、`motion/drive.ts`，混合时用 `app/chainPose.ts` 约束双脚。初次放大出现支撑脚漂移和末端速度过快，修正后沿用原有接招测试阈值。
- `sdk/performance.ts` 只提前准备下一动作，位移和实际接触沿用原时间。示例 19 和 20 从打包 SDK 读出的提前量为 294 和 245 毫秒。命中有效目标才有停顿和受击，`motion/response.ts` 使用实际接触后的秒数。自带动画片段沿用原时间。外部适配方式见 [SDK 说明](sdk/README.md)。
- 参考 [Riot 的技能视觉更新复盘](https://www.leagueoflegends.com/en-us/news/dev/dev-behind-the-scenes-of-vfx-updates/)，检查深色主体、亮边和角色剪影。`vfx/material.ts` 和 `app/inkStrike.ts` 负责明暗，持物本身仍有发光颜色。远程亮暗版在相同出手后时刻取样，飞行和接触数据相同，画面有变化。
- `app/impactSound.ts` 共用力度参数，预览和录像分开核对。用受控双接触在 Edge Web Audio 离线渲染，48 kHz 下两条路径都从采样点 48048、49200 起音，拆窗与整窗一致。这一项不测声卡延迟。实录的命中和落空另有音轨，落空只保留挥过声。
- `sdk/impactEdit.ts` 处理本地口语追改，选中单招和整套分别验证。未识别的表达交还现有创作流程。本次使用原创工程和现有角色，未新增角色模型。

## 实测范围

在实装 astral 骨架上以 120 Hz 测完整动作，默认普攻右掌累计路程从 2.097 到 2.523 米，重击从 2.458 到 2.819 米。五种挥击两两衔接共 25 组，最大支撑脚水平漂移 1.78 毫米，最大离地误差 1.42 毫米。新增主拍手掌位置对照保留水平 0.01 毫米容差，考虑重新落脚引起的高度变化，垂直容差单独设为 0.5 毫米。六个角色另测换手、幅度、力度和回拖。上述接招最大值仅覆盖测试骨架与采样条件。

类型检查通过，工作台及模块回归 347 项通过，SDK 包用例 9 项通过。独立 WASM 复测 32 项通过，112 组对照覆盖 11816 个时刻。额外在空目录安装 tgz，读取示例 18 至 21，追改前后对比占用时长和接触事件。Windows 解压自检通过 21 份示例，随包服务另测中间节点的更改、撤销重做、两次重开和远程明暗。

Chrome 静音按 1 倍速重播 23 条工作台录像和 3 条合片，共 2661 帧，解码丢帧为 0。另有 929 帧的无声操作教程，约 31 秒。技能成片为带声音的 30 fps 导出。解码统计不能代表每台电脑实时渲染的帧率。

## 本地复现

在 SkillStudio 下运行，需有依赖、Node.js 22.16+、Chrome、Edge、FFmpeg、ffprobe 和 Windows 中文字体。下列回放命令使用本机已留存的旧版录制基线。换机时将 `loadout/review` 下原工程、同名 JSON、report.json 和原速 MP4 保留在用户文档的 SkillStudioDev 下。缺旧片时仍能从空白完成编辑、录屏、近远与界面回归。

```powershell
npm run check
npm run build
npm run build:sdk
node --import tsx --test --test-concurrency=3 tests/*.test.ts contrib/facing/facing.test.ts contrib/traverse/*.test.ts contrib/slotintent/test.ts contrib/slotintent/sdk.test.ts contrib/inputqueue/inputqueue.test.ts
node --test --test-concurrency=2 tests/sdk-score.mjs tests/sdk-extensions.mjs tests/loadout-smoke.mjs
node --import tsx contrib/impactcheck/run.ts
$env:SKILL_PORT='48938'
node server/start.mjs
```

已有工作台时沿用其端口。另开 PowerShell 执行下列命令。

```powershell
$env:SKILL_PORT='48938'
$out=Join-Path $env:TEMP ('SkillStudio-'+[guid]::NewGuid())
$env:STUDY="$out/guide"
node tests/impact-guide.mjs
$env:STUDY="$out/main"
$env:CASES='before,edit,hit,miss'
node tests/impact-ui.mjs
Remove-Item Env:CASES
$env:STUDY="$out/far"
node tests/expression-ui.mjs
$env:STUDY="$out/drive"
node tests/drive-ui.mjs
node tests/impact-reel.mjs "$out/drive" "$out/main"
foreach ($name in 'guide','main','far','drive') {
  node tests/vfx-playback.mjs "$out/$name"
}
```

双接触对照可用 `node tests/audio-window.mjs <hit.skillproject路径> <新输出目录>`。独立基线及复跑方法见 [组合验收](contrib/impactcheck/README.md)。Windows 包用 `pwsh -NoProfile -File delivery/pack.ps1` 重建。
