# 海港兄妹短片复核

在工作台的 **示例题材** 里选片，点 **看样片**。关闭放映窗后可逐镜改戏，也可直接打开下表中的工程。两部片都用 **写实 · 海港**，对白已嵌入工程，回放无需模型。成片为 1280 × 720、30 fps，下文帧号从 0 起。

| 原速成片 | 可编辑工程 | 版本 |
| --- | --- | --- |
| [《备用钥匙》](dinner.mp4) | [504 帧，16.80 秒](../examples/dinner.take.json) | 人工指定六拍，Qwen3.5-9B 写词，保留模型原句 |
| [《周五》](friday.mp4) | [515 帧，17.17 秒](../examples/friday.take.json) | 在同一剧本上人工改三句、两处表演 |

## 从剧本到配音

先给出[兄妹关系和剧情](writer-dialogue.json)，再补[逐拍要求](writer-pickup.txt)，锁定每镜演员和动作。[模型原稿](writer-pickup.json)与[系统配音工程](../examples/dialogue.take.json)、《备用钥匙》的台词一致。[编剧对照](writer.md)保留了此前未达预期的版本。

两部成片用 [Qwen3-TTS 同批配音](voices.mjs)，妹妹许岚用 Vivian，哥哥许冬用 Dylan。两版第 1、2 镜原声逐字节相同，第 4 镜都是哥哥无言走近。钥匙只在对白中出现，没有实物交接。

| 镜号 | 《备用钥匙》 | 《周五》人工改写并重配 |
| --- | --- | --- |
| 3 | 它皮厚，死不了。 | 那你……一回浇一小勺。 |
| 5 | 那……你哪天来都行？ | 所以，你礼拜几来？ |
| 6 | 每周五吧，来你家做红烧肉。 | 周五。饭多煮一碗，我带排骨。 |

《周五》第 3 镜另选“欲言又止”，第 6 镜选“缓和”。两版都在末句后留 24 帧看对方反应。

## 看走位和表演

先看《周五》的[固定全身](friday-wide.mp4)，再看[反面](friday-reverse.mp4)、[成片机位](friday-auto.mp4)和[初始间距增加 22%](friday-spacing.mp4)。四段均为 800 × 450、515 帧、30 fps。第 200 帧妹妹开始找补，第 286 帧哥哥起步，左、右脚分别在第 303、318 帧落地，第 322 帧妹妹追问。

[鞋底测量](feet.json)覆盖原班演员、互换造型和两种间距。四次都走近 0.60 米。原班演员导入时左、右鞋底最大水平漂移分别为 19.948、15.204 毫米。修正鞋底绑定后，按计划支撑区间跟踪同一批鞋底顶点，四组的鞋底高度和水平漂移在记录精度下均为 0 毫米。地面为平面 Y=0。另见[身体动作单独排演](kinetics.md)，其固定脚点测量只适用于该排演。

[工作台复测](cast-checks.json)把《周五》第 3 镜临时改成“坚决”，保存重开后表演仍在，六镜 PCM 不变。该次播放预制片时两片分别丢 2、0 帧。另一次从工程缓存放映时，[《备用钥匙》](dinner-checks.json)丢 0 帧，[《周五》](friday-checks.json)丢 1 帧。两次放映的负载和解码路径可能不同。

[两位海港演员](../app/humans/Harbor-CREDITS.md)使用工程已有骨架和服饰。[交谈动捕](../docs/References.md)提供部分手臂动作，视线和口形另行驱动。口形按语音能量开合，未区分音素。旧披肩大幅抬臂时仍可能露出袖山。

## 复测命令

在 NpcSandbox 下安装开发依赖。鞋底测量只用 CPU。浏览器复测需 Chrome，录片另需 FFmpeg。用 `npm.cmd start` 在 47972 端口启动工作台后，在第二个 PowerShell 窗口运行以下命令。

```powershell
$env:NPC_OUT = Join-Path $env:TEMP 'NpcHarbor'
New-Item -ItemType Directory -Force -Path $env:NPC_OUT | Out-Null
node review/feet.mjs examples/friday.take.json (Join-Path $env:NPC_OUT 'feet.json')
$env:NPC_WIDTH = '800'
node review/run.mjs examples/friday.take.json wide reverse auto spacing
node review/verify-film.mjs examples/friday.take.json
```

将最后一行的文件换成 `examples/dinner.take.json` 可复测另一版，输出会复用同名文件。[工作台改戏脚本](cast.mjs)用 `node review/cast.mjs` 执行，会更新 `review/cast-checks.json` 和 `review/tmp` 下的测试文件。
