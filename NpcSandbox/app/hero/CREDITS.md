# 传说演出的两套服装

| 沙盒衣装 | 参考骨架与可动面部 | 外部服装、发型与材质的原始模型 | 服装三角面 |
| --- | --- | --- | ---: |
| Azurite.glb | HarborScholar | Grab3D [Kunoichi](https://grab3d.com/models/characters/kunoichi/) · [带骨骼 GLB](https://grab3d.com/dl/kunoichi-rigged/kunoichi-rigged.glb) | 65,999 |
| Cinnabar.glb | HarborPilot | Grab3D [Samurai](https://grab3d.com/models/characters/samurai/) · [带骨骼 GLB](https://grab3d.com/dl/samurai-rigged/samurai-rigged.glb) | 65,998 |

Grab3D 将上述原始模型按 [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) 提供。[上游许可与制作说明](https://grab3d.com/license/) 说明部分模型含 AI 辅助生成及 Blender 整理。成人演员、骨架、皮肤、眼球、牙齿、手指与表情沿用项目的 [Harbor 角色](../humans/Harbor-CREDITS.md)，MakeHuman 系统素材条款见 [MakeHuman-LICENSE.md](../humans/MakeHuman-LICENSE.md)。这些许可仅指各自的上游素材。

项目按两位演员的绑定姿势重剪服装、适配头发与袖口、调整权重并简化网格。服装 GLB 需由 `app/hero/index.mjs` 的 `dressHero(source, scholar)` 接回对应的 163 骨演员，运行时另加滚边立领与眼部材质。世界坐标为右手系、Y 向上、米制，演员正面朝 +Z。当前发尾用骨骼权重跟随头颈，近距离斜后方仍可见少量发束、后领和袖口接缝。

## 复现

日常播放只需随包的本地素材。若要重新制作，在 NpcSandbox 源码目录运行下列 PowerShell 命令。制作脚本核对两份下载文件的 SHA-256，输出在工作目录的 `rebuilt` 子目录。试拍脚本使用本机 Chrome、软件 WebGL 与随项目提供的月桥工程，在正面全景、反面和成片机位检查同一组帧，并改变一次站距。

```powershell
$work = "C:/Temp/NpcHeroAssets"
New-Item -ItemType Directory -Force $work
foreach ($id in 'kunoichi','samurai') {
  Invoke-WebRequest "https://grab3d.com/dl/$id-rigged/$id-rigged.glb" -OutFile "$work/$id.glb"
}
npm install --prefix $work --ignore-scripts meshoptimizer@0.25.0
python -m pip install numpy==2.4.4 scipy==1.18.1 Pillow==12.2.0
$env:OPENBLAS_NUM_THREADS=1
python review/hero-outfit.py $work
node review/hero.mjs "$work/check"
```
