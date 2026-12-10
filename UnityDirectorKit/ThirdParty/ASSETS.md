# 可分发素材

下列路径相对于 `Packages/com.cinematic.director/Runtime`。表格列出包内写入磁盘的图像、几何、动作和地图参考文件。FBX 保留模型、动作和材质引用，发布时将其中的工作机绝对路径整理为相对文件名。运行 `python Tools/PrepareCast/sanitize_fbx.py Packages/com.cinematic.director` 可核验 FBX 节点、路径和压缩数组。Unity 的 `.meta`、材质与角色配置保存导入参数和资源引用。

| 包内资产 | 制作者、改动和许可 |
|---|---|
| `Resources/DirectorCast/{Knight,Mage,Barbarian,Rogue_Hooded}.fbx` 与四张同前缀的 `Color.png` | Kay Lousberg，KayKit Adventurers 1.0。原版可再分发，采用 CC0 1.0。自原版 GLB 转 FBX、筛选动作并抽取原始调色板。[版本与转换说明](../Tools/PrepareCast/ASSETS.md) · [原包授权](KayKit-Original.txt) |
| `Resources/CinematicGuest/Einar.fbx`、`EinarGuest.prefab`、`Materials/*.mat`、`arm-normal.png`、`clothing-normal.png`、`clothing.png`、`eyes.png`、`fingers-normal.png`、`skin.png`，以及 `Resources/DirectorCastProfiles/Einar.asset` | Einar Rig (CC-BY) Blender Foundation &#124; studio.blender.org。《Charge》角色 v1 由 Demeter Dzadik 发布。此版转换骨架和头发，并调整材质、贴图与形状键以用于 Unity；采用 CC BY 4.0。FBX 内 10 个动作重定向自 Quaternius 的 Universal Animation Library，原动作采用 CC0 1.0。[作者角色页](https://studio.blender.org/characters/einar/v1/) · [原版动作](https://quaternius.com/packs/universalanimationlibrary.html) · [完整署名和改动记录](../Packages/com.cinematic.director/Runtime/Resources/CinematicGuest/Einar-Credits.txt) |
| `Map/Resources/DirectorMapArt/{CommonTree_2,CommonTree_4,Pine_3,Fern_1,Bush_Common,Rock_Medium_1,Rock_Medium_3}.fbx`，以及 `Bark_NormalTree.png`、`Leaf_Pine_C.png`、`Leaves_NormalTree_C.png`、`Leaves_TwistedTree_C.png`、`Leaves.png` | Quaternius，Stylized Nature MegaKit Standard，CC0 1.0。使用原 UV，缩放颜色图，调整灌木配色。[作者发布页](https://quaternius.com/packs/stylizednaturemegakit.html) · [源文件与加工说明](../Tools/PrepareMapArt/ASSETS.md) |
| `Map/Resources/DirectorMapArt/{ForestLitter,Gravel,Stone}.jpg` | Poly Haven，分别为 Forest Floor、Gravel Floor 和 Rock Face 03 的 1K 漫反射贴图，CC0 1.0。[Forest Floor](https://polyhaven.com/a/forest_floor) · [Gravel Floor](https://polyhaven.com/a/gravel_floor) · [Rock Face 03](https://polyhaven.com/a/rock_face_03) · [素材许可](https://polyhaven.com/license) |
| `Map/Resources/CanyonPlan.bytes`、`IslandPlan.bytes` | 项目使用 Pillow 绘制的自有俯视示例，两份文件均为 PNG。绘制多边形、路径与保存步骤见[制图脚本](https://github.com/caihongqiu417/DirectorStudio/blob/codex/portable-director-tools/UnityDirectorKit/Tools/MapAssistant/make_references.py)。 |
| `Map/Resources/JadeCanyon.bytes` | 项目制作阶段生成的原创峡谷概念图，PNG。源作品与包内图像 SHA-256 均为 `3aaab2c94677466dbc3d9912ab6af3f4ca5ec2927b9f41bef295a1d2159a1095`。 |
| `Resources/DirectorSkies/{海岸晨光,晴日薄云}.bytes` | Poly Haven 以 CC0 1.0 发布的两幅 1K OpenEXR。作者、原图与文件校验值见[全景素材](Panoramas-CC0.md)。 |

Creative Commons 许可全文随包提供。[CC BY 4.0](CC-BY-4.0.txt) · [CC0 1.0](CC0-1.0.txt)
