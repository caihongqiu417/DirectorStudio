# 海港演员的来源和接入

两位成年演员来自 DirectorStudio 工程的 `Assets/Resources/Cast`。原始 FBX、纹理和表面参数保存在同名角色目录，美术制作记录见 `CAST-SOURCES.md`。沙盒只读取此目录下自带骨骼和贴图的两个 GLB。

- 沈渡 `HarborPilot.glb` 使用 MakeHuman 1.3.0 系统人体、男装、靴子、头发与面部资源。项目制作了披风、开衩长衣、织锦肩带、腰封和胡茬。
- 闻绫 `HarborScholar.glb` 使用同一发行版的女性人体、女装、鞋、发辫和面部资源。项目制作了交领短褂、立领、褶裙、耳坠和铜玉扣。

MakeHuman Team 将系统美术素材、表情与姿态按 [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) 发布，许可说明见 [上游第 C、D 节](https://github.com/makehumancommunity/makehuman/blob/master/LICENSE.md) 及随附的 [MakeHuman-LICENSE.md](MakeHuman-LICENSE.md)。GLB 包含项目的造型、服饰、材质和待机编排。上游美术许可仅说明 MakeHuman 提供的部分。外接动作的来源与条款单独记录。

## 坐标和骨架

每人 163 个关节，右手系，单位米，Y 向上，正 Z 朝前，演员左侧为正 X。下表是 Three.js 在待机第 0 帧实测的世界 Y 值，演员尚未缩放。若地面在 Y=0，可先减去鞋底高度，再对外层节点应用统一比例。

| 演员 | 鞋底 | 眼球中心 | 发顶 |
|---|---:|---:|---:|
| HarborPilot | -0.02402 | 1.52801 | 1.64471 |
| HarborScholar | 0.00216 | 1.39278 | 1.50001 |

GLB 中的 `root` 位于骨盆。脊柱、颈、头可用 `spine03`、`neck01`、`head`。左右成对的眼球、上臂、前臂、手腕、大腿、小腿和脚分别用 `eye`、`upperarm01`、`lowerarm01`、`wrist`、`upperleg01`、`lowerleg01`、`foot` 加 `.L` 或 `.R`。Three.js GLTFLoader 会去掉点，例如 `eyeL`。角色眼球的局部旋转轴与世界轴不同，叠加视线前先取绑定姿势。

原 FBX 第 0–48 帧以每秒 24 帧保留为两秒的 `Idle` 动画。待机会写入骨骼，请在动画采样后再处理眼神。说话、眨眼等形态键不在动画里。每帧同步更新 `FaceBody`、`Teeth`、`Tongue`、`Brows` 的四个权重，初始值均为 0。

| 形态键 | 表现 |
|---|---|
| Fcl_MTH_Joy | 嘴角上扬 |
| Fcl_BRW_Surprised | 抬眉 |
| Fcl_EYE_Close | 双眼闭合 |
| Fcl_MTH_A | 张口，满幅时最大顶点位移约 42–47 毫米 |

这是简化的开合口型。对白可先试 0.08–0.32 的张口权重。模型没有分别控制唇形、发音和下巴的完整面捕通道。

## 服装适配

针对这两个 FBX，在绑定姿势下局部收进内衫袖山和被外套覆盖的肩部皮肤，保留外衣、袖口、手部和骨骼权重。距中线 10–15 厘米的内衫区域，男装最高点从 1.388 米降为 1.356 米，女装从 1.250 米降为 1.208 米。对照 `examples/letter.take.json` 的近景第 204、395 帧，内衫不再从外衣肩头露出。这些尺寸只用于本次服装适配，换装或大幅抬臂需要重新检查。

## 从源码复现

在含原始 Cast 文件的仓库根目录执行。需要 Blender 5.0.1、Python 及 Pillow，检查脚本使用沙盒的 Three.js、playwright-core 和本机 Chrome。若 Blender 已在 PATH，可省略 `--blender`。临时模型写入系统临时目录。

```powershell
python NpcSandbox/review/export-humans.py --blender D:/ProgramFiles/Blender5.0.1/blender.exe
node NpcSandbox/review/check-humans.mjs "$env:TEMP/harbor-faces.png"
```

导出保留皮肤底色和头发的 2048 像素原始长边，法线和多数不透明衣料缩小到最长 1024 像素。头发、眉毛和眼部沿用原始透明度裁剪。检查脚本在浏览器解码实际 GLB，检查骨骼、贴图、表情初始值与待机位移，打印测量值。省略图片路径可仅运行加载检查。截图只检查模型的静态初始表情。
