# 片场演员来源与求值

## 沈渡 · 海港领航人

HarborPilot 的人体、摄影皮肤底图、眼睛、眉、马尾、牙齿、舌、内衣与靴子来自 MakeHuman 1.3.0 安装包的系统美术资源。使用的系统衣装为 male_casualsuit01 和 shoes03。片场另外制作了开衩长衣、斜肩披风、滚边、织锦肩带和腰封。面部增加下巴和颧骨调整、按脸部 UV 绘制的胡茬以及从皮肤底图生成的微表面法线。后者是强度有限的纹理近似。作品没有使用王者角色资产。[MakeHuman 系统美术资源与导出许可](https://github.com/makehumancommunity/makehuman/blob/master/LICENSE.md)

微笑、抬眉、合眼、张口取自 MakeHuman 自带面部 pose units。准备脚本在该演员的 163 骨骨架上求值，并写成可单独驱动的四条形态键。两颗眼球保留原骨骼。MakeHuman 参考底图、游戏材质和本项目写入的演出动作应分开理解。系统美术资源按 CC0 1.0 分发，本地许可见 Source~/MakeHuman-LICENSE.md。

开发机的生成顺序为 Blender 后台运行 Source~/harbor_mesh.py，接着用带 NumPy 和 Pillow 的 Python 运行 Source~/brocade.py，再用 Blender 运行 Source~/convert.py 并传入 HarborPilot。前一步写出的 standard.glb、bones.json、纹理与表面清单供后一步读取。Unity 的 PrepareActors.Run 将 FBX 分段并绑定独立材质。

Windows 正式配置播放器在 800×550 定机位下验证了真实蒙皮和表情。三张原图与所用显卡、各通道变形顶点数和步态复测数据在 Source~/Verification/HarborPilot.json 附近。900×600 注视对手试验另在 Source~/Verification/Gaze 保存了固定机位和身体姿势下的原图、数据和复现脚本。

走位轨上的“动作匹配”读取每位演员自己动作库的采样。BakeLocomotion 在 Unity 以 24 Hz 求值脚踝位置、速度和接触近似值。动画都是原地表演，参考地速和转弯轨迹由片段的制作参数给出。领航人的待机、走、跑、左右转步和收步共有 163 个可搜索源帧。左右转步和收步是项目制作的骨骼动画。其他演员按自己的素材建库，有些缺少转步和收步。

运行时向前查询 0.25 秒与 0.5 秒的路线，结合当前地速、转向和上一姿势所预测的双脚位置、速度和接触选下一源帧。片段切换用约 0.1 秒交叠。动作轨的手动全身表演或上身覆盖继续作为上层。接触标签综合脚踝高度、垂直速度，以及参考地速和转速下的水平滑动估算。当前系统没有脚底 IK 锁定、地形贴合或多人碰撞。

## 闻绫 · 海图绘师

HarborScholar 与领航人共用 MakeHuman 1.3.0 的 CC0 美术数据和本项目演出链。她使用独立的成年女性体型及面部参数，配有系统的女性皮肤、brown_eye 眼球、eyebrow010 眉毛、braid01 头发、female_elegantsuit01 内搭、shoes01 鞋。工作台的造型增加交领短褂、立领、褶裙、铜玉扣与耳坠。服装染色、织纹、几何裁片和饰件生成步骤随源码保留。[MakeHuman 资源许可](https://github.com/makehumancommunity/makehuman/blob/master/LICENSE.md)

从 Source~ 中用 Blender 执行 harbor_mesh.py 并以 HarborScholar 为末尾参数，它会调用 scholar_cloth.py。用 Python 运行 scholar_weave.py 完成底色和法线，再以同一演员名在 Blender 执行 convert.py。此模型在独立 Windows Player 读取到 29,951 个顶点、24 个蒙皮网格、13 个材质、163 骨、四条面部控制、八段动作和 163 个动作匹配候选源帧。验证的双人原图、单人实拍、同机位工程、运行脚本和求值数据均在 Source~/Verification/HarborPair。

闻绫的「蓄力与释放」工程对举臂动画 Cheer 做源时间重映射。旧外褂腋下的相邻顶点分别绑在脊柱和上臂。抬手时，腰侧布料被拉出尖角。外褂、衣襟与领口现在从内衫的胸廓区域取权重。袖子根部按原裁片拓扑平滑胸廓到上臂的权重过渡。在 Blender 5.0.1 逐帧读取同一动作的 49 个源帧，测量每条边相对静止网格的最大伸长。外褂由 217.47 mm 降到 0.88 mm，内衫袖子由 112.36 mm 降到 29.25 mm。下面的命令从仓库根目录运行，需要 Blender 在 PATH 中。

```powershell
blender -b --python-exit-code 1 -P Tools/Verification/GarmentBinding/verify_windup_skin.py -- Assets/Resources/Cast/HarborScholar/HarborScholar.fbx
```

## 姿势、接触和交接

在演员的“姿势”页选“在当前帧定姿”。选择骨盆、脊柱、胸椎、颈、头或四肢关节，填局部转角，再设峰值权重和淡入、保持、淡出的帧数。列表只显示当前模型能映射到的真实关节。角度以角色绑定姿态校准到角色右、上、前轴，然后随当前关节运动。片场先采样原动画，再叠加姿势，随后计算眼神与手部接触。形态键仍按表情轨独立求值。两种实际骨架的动作叠加、倒拖、恢复和新工程重放可查 Source~/Verification/Poses。

演员的“接触”页可选择左右手、独立道具的具名表面接点或另一位演员的手。给道具勾选“掌心贴向表面”，腕部还会按表面法线旋转。窗口列出接触区间、当前目标和掌心误差。双骨 IK 按这名演员的实际肩、肘、掌心求解，超出臂长时手停在可达位置。带明确手指关节的骨架用指根校准掌心，其他骨架用腕与前臂估算。系统没有布置手指抓握，也没有全身平衡或身体间碰撞求解。

“道具交接”设置给出者、接收者及其左右手、道具、持有起止帧和交换帧。两只手可握同一个局部点，也可分别握物体两侧。片场在交换帧实算两只手，测量握点对齐后的距离；超出臂长或误差超过容差时保留原持有人。持有期间道具跟随手掌的位置，朝向保留首次持有时的作者或烘焙旋转；结束帧之后恢复布景或物理烘焙轨。新打开作品直接跳到交换后的帧，仍会回算当时能否交付。Source~/Verification/Hands 保存了两个演员组合、同一窗台换件、目标移远、连续交接和倒拖的实测数据。

## Sakurada Fumiriya 与 Sendagaya Shino

两名角色的原始造型和模型由 pixiv 的 VRoid Project 制作。作者分别将 Sakurada Fumiriya 和 Sendagaya Shino 指定为 CC0，允许编辑和再分发。片场接入的是着衣的人形游戏角色，有脸、身体、头发、服装和分开的眼部材质。两位演员均按原造型呈现。[Sakurada 原作者说明](https://vroid.pixiv.help/hc/en-us/articles/360014788554-Sakurada-Fumiriya) · [Shino 原作者说明](https://vroid.pixiv.help/hc/en-us/articles/360013482714-Sendagaya-Shino) · [带 VRM 下载的再发行记录](https://opengameart.org/content/vroid-studio-cc0-models)

| 演员 | 输入 VRM 的 SHA-256 |
|---|---|
| Sakurada | a36e91b81518c59f6da0e3f34a176b79090a8c68cc6bd5fe03c1560744b283f3 |
| Shino | f11b2648e7e588ae171ad1c32e465f84e5b130b1d1789e3a3702946c0981d2a9 |

两份 VRM 都列出 54 项标准人形关节。两份转换分别保留 17 个具名材质、原分辨率的底色与切线空间法线、原骨架与脸部形态键。VRM 原有的 MToon 材质在 Unity 中以 Built-in Standard 光照的片场材质重新解释。透明贴片用 Alpha Cutout 处理，头发动态与原 MToon 轮廓线没有包含在本次转换中。

表情面板直接驱动原始微笑、抬眉、闭眼、张口形态键。原 VRM 不含身体表演片段。当前的 Idle、Walking_A、Running_A、Interact 与 Cheer 是在各自的原骨架上新制并离线烘焙的五段循环或单次表演。不会把程序制作的走跑标为动捕。LookAt 作用于实际头骨，摄影机跟随使用演员左右眼骨中点。

开发目录下 `Source~/prepare_glb.py` 从给定 VRM 提取原纹理并恢复标准 glTF targetNames。`Source~/convert.py` 用 Blender 5.0.1 保留形态键、骨骼和衣着，并在 24 fps 时间轴烘焙表演。PrepareActors.PrepareFilmActor 在 Unity 内按源帧段切动作，匹配各材质，随后写出能由独立 Player 读取的演员记录。

## KayKit 与原创头像

Knight 和 Mage 来自 Kay Lousberg 的 KayKit Adventurers Character Pack 1.0。两个原始 FBX 和各自的色板 PNG 均取自作者仓库的提交 `672074b73ba276876a19e8816ecdc5241817ab47`。作者随包许可为 CC0 1.0，原文保存在同目录 LICENSE-KayKit.txt。[作者源文件目录](https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0/tree/672074b73ba276876a19e8816ecdc5241817ab47/addons/kaykit_character_pack_adventures/Characters/fbx)

| 文件 | SHA-256 |
|---|---|
| Knight.fbx | b25e35cc7eaaa3c7c103f10a4f41fde1cbd81936fede9aa9ae4efbd29d40ba1b |
| knight_texture.png | 5d250ccc5da020e6126bfa3839f83bd9a465a951ed223e4d13c08b1925e154d4 |
| Mage.fbx | 93b401d56e2547316f8841a4ac0086011c64d79185c9cb7623567c2dbf125c7d |
| mage_texture.png | ea49f094b960402635fe51db9f1864960c97271b17f2e3554e5aca1b2bbba144 |

PrepareActors.Run 导入 FBX 的 Generic 骨架，显式绑定色板贴图，选出文件自带的待机、行走、跑步、互动、坐卧和跳跃片段。工作台用米和场次帧控制根的位置，AnimationClipPlayable 按动作源时间采样蒙皮。上半身轨通过 AvatarMask 覆盖脊柱以上骨骼。眼睛、嘴部等面部通道按演员的实际资源显示。

Puppet 是片场原创头像与 KayKit 骑士衣身合成的独立选角。PrepareActors.BuildHead 生成头部、耳、五官和头发网格，把微笑、抬眉、眨眼和张口写成四个 Unity BlendShape。头像随头骨运动，表情时间线在身体动作完成求值后写入形态键。此处的场景材质和深度景深是为 Built-in 管线制作的预览实现。

## 两名海港演员的特写材质

开发时从 MakeHuman high-poly 眼球读取了分离的内外网格和两眼的实际纹理区域。片场的眼表材质在外层表面计算介质高光，并用折射方向在有深度的虹膜平面取色。导演可调整虹膜深度（毫米）和表面粗糙度。皮肤细节控制的是由角色原始 2048 像素色图高频成分生成的法线，未测量毛孔几何，也没有实现皮下散射。两位演员的渲染控制只写各实例的皮肤和眼睛材质。[MakeHuman 素材说明](https://download.makehumancommunity.org/mpfb/docs/materials/overview.html) [Disney 眼部结构测量研究](https://studios.disneyresearch.com/2014/11/19/high-quality-capture-of-eyes/)

Source~/Verification/Eyes 保留独立 Windows Player 的 13 组同机位光栅实拍和测量脚本。正面切换眼表时，600×400 图上有 1,052 个像素至少一个色通道的差值超过 3/255，改变皮肤法线强度时为 5,491 个像素。左右转头每步 1.5°，固定眼区相邻帧的眼表差分平均变动 1.96–2.12 个 8 位色值。该数值含转头带来的高光位移，适用于这组灯光和画幅。
