# 角色与动作来源

## KayKit 角色

以下三位角色、蒙皮、贴图和骨骼动画来自 Kay Lousberg 的 [KayKit Adventurers Character Pack 1.0](https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0/tree/672074b73ba276876a19e8816ecdc5241817ab47)。作者按 [CC0 1.0 Universal](https://creativecommons.org/publicdomain/zero/1.0/) 发布，包内 [LICENSE.txt](LICENSE.txt) 是作者原始声明的副本。可对照[上游原文](https://raw.githubusercontent.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0/672074b73ba276876a19e8816ecdc5241817ab47/addons/kaykit_character_pack_adventures/LICENSE.txt)。

| 文件 | 上游 GLB | 角色 |
|---|---|---|
| mage.glb | Mage.glb | 星帽术士 |
| knight.glb | Knight.glb | 金盔骑士 |
| rogue.glb | Rogue_Hooded.glb | 兜帽游侠 |

原件在上游的 `addons/kaykit_character_pack_adventures/Characters/gltf/`。三位角色共用同一套风格化人形骨架，服饰、网格和预览身高不同，手部为连指手套。掌心使用骨架握持挂点。原动画为骨骼关键帧，未使用真人动捕数据。预览以米、秒为单位，Y 向上，角色正面朝本地 +Z。

## 如何复现

在 SkillStudio 下执行下列命令，需要 Python 3.10 或更新版本。仅重打包素材时需要下载原始 ZIP。

```powershell
Invoke-WebRequest "https://codeload.github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0/zip/refs/heads/main" -OutFile "$env:TEMP/adventurers.zip"
python motion/pack_actors.py "$env:TEMP/adventurers.zip"
node --import tsx --test tests/motion.test.ts
node tests/motion-review.mjs "$env:TEMP/SkillStudioMotion" --movie
```

脚本校验 ZIP 的 SHA-256 为 `e19176d799036452bc783c00dd1036e158c66c5a43b7285ccbfea3466d6f57bf`，对应提交 `672074b73ba276876a19e8816ecdc5241817ab47`。操作者若遇到上游更新，请核查来源和版本。打包保留原始骨架、权重、服饰和嵌入纹理，移除手持道具、未用动作及动画制作辅助控制器轨，并将骨名中的点替换成下划线。

保留的九段原动画为 Idle、Spellcast_Long、Spellcast_Shoot、Spellcast_Raise、1H_Melee_Attack_Slice_Horizontal、Jump_Full_Short、Running_A、Walking_A、Hit_B。运行时按离手秒对齐表演，镜像骨骼以更换惯用手，双手施法时合拢两臂，腾空时叠加根节点位移，冰冻时停在后仰姿势。

## 林地巡守

`ranger.glb` 采用成人比例、65 关节骨架，含独立指骨。原作者为 Quaternius，素材来自 [Universal Base Characters](https://quaternius.com/packs/universalbasecharacters.html)、[Modular Character Outfits – Fantasy](https://quaternius.com/packs/modularcharacteroutfitsfantasy.html)、[Universal Animation Library](https://quaternius.com/packs/universalanimationlibrary.html) 和 [Universal Animation Library 2](https://quaternius.com/packs/universalanimationlibrary2.html) 免费版。上述四包均由作者按 CC0 1.0 发布。

选用 [The Lost Storm 的 CC0 资产整理版](https://github.com/marginsystems/the-lost-storm/blob/3b798dd4e01ceb52b740c22d04159b9099a36f50/ASSETS.md)。[来源与摘要](ranger-sources.json) 逐项记录了原件路径及 SHA-256，[许可记录](Quaternius.txt) 保留该仓库的声明。仅取头、颈、眉眼、巡守服装与八段动作。用 glTF Transform 去掉服装变体，合并同骨架的头部和服饰，按原始和目标静止姿态的关节世界朝向差修正各局部旋转，按髋高比例换算骨盆平移。运行时从腕到中指根取 79% 处作掌心，双手时取两掌中点。

以下命令仅在需要重新打包时执行。额外工具安装到临时目录，不加入工作台运行依赖。

```powershell
$scratch = Join-Path $env:TEMP 'SkillStudioRanger'
New-Item -ItemType Directory -Force $scratch
npm install --prefix $scratch '@gltf-transform/core@4.3.0' '@gltf-transform/extensions@4.3.0' '@gltf-transform/functions@4.3.0' 'meshoptimizer@0.24.0'
node motion/pack_ranger.mjs $scratch
```

## 检查挂点和脚步

复拍使用本机 Chrome 和 FFmpeg。四个角色从左至右分别演示右手、双掌、左手和独立骨架右手，绿色小点表示挂点。输出包括前、侧、背面关键帧以及正反机位 30 fps 全身视频。单测按 30 fps 检查支撑足的最终蒙皮鞋底与水平前掌漂移。KayKit 的行走周期为 32 帧，取第 4–13 帧及后半周期的对应帧。巡守的行走周期为 40 帧，取第 6–14 帧及后半周期的对应帧。测试样例只覆盖平地匀速行走。
