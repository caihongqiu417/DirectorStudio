# 可替换的场地、演员与镜头

从同一张原画里，导演可能只想取一束窗光，也可能想把一段阶梯搭成能走的布景。这两种用法应该可以独立选择。工作台保存原图、作者圈选的位置、参考机位、灯和场景物件。米制位置和材质分别可改，原图里没有画清的区域可以留给人设计。

| 创作者的输入 | 当前工作台中的操作 | 阅读与取舍 |
|---|---|---|
| 俯视草图上颜色相近的两块地 | 在图上给不同区域点示例，预览分区再写入地形，可以局部改画。用不同长宽比和颜色的图检查结果 | 将标记作为多个起点，按路径上最大的相邻颜色跳变比较分区。该做法取自图像森林变换的最小最大路径，地表语义由本图的作者决定。[Falcão、Stolfi 与 Lotufo 的论文](https://user.it.uu.se/~filma606/GraphBasedImageProcessing2021/Reading/ImageForestingTransform.pdf) |
| 白天山谷的透视原画、室内的窗光稿，或多个方向的草图 | 将图并列作为参考，选地标、对应机位和落点。平行方向清楚时可以校焦。照明参考可分别框主光与阴影色，采用后仍能改灯 | fSpy 给出用消失点约束相机的方法；同一实景的重叠照片可研究 COLMAP 重建。两位画师分别画的山背面和正面并不天然满足同一相机模型。COLMAP 在这里属于研究候选。[fSpy](https://fspy.io/) · [COLMAP 工作流](https://colmap.github.io/tutorial.html) |
| 更换岛、桥、演员或者挡路的道具 | 走位从现场承重面取高；地形与桥面的支撑同道具遮挡分别取样。技能可设置是否受布景阻挡，以及按整个区域或按扩展的波前起效 | Unity 提供按物理场景查询射线的 API。工作台使用自己排演场的物理场景；测试时交换同一只箱子、挪走演员或拆桥，观察同一技能或走位的结果。[PhysicsScene.Raycast](https://docs.unity3d.com/ScriptReference/PhysicsScene.Raycast.html) |
| 用 38 毫米群像跟两人，分开时仍要保留动作空间 | 勾选演员，在两个时间点记录焦距、方向与画幅占比。两位演员一同挪位后，镜头按本帧的演员位置重新取景 | Cinemachine 的目标组与 Group Framing 把主体和画幅作为输入。这里从演员的实际蒙皮量尺寸，镜头绑定写入可倒带的作品关键帧。Lino 与 Christie 的 Toric Space 则提供下一步双主体画面内拖动的研究依据。[Cinemachine 源码](https://github.com/Unity-Technologies/com.unity.cinemachine/blob/main/com.unity.cinemachine/Runtime/Behaviours/CinemachineTargetGroup.cs) · [Group Framing](https://docs.unity3d.com/Packages/com.unity.cinemachine@3.1/manual/CinemachineGroupFraming.html) · [SIGGRAPH 论文](https://cinematography.inria.fr/files/2015/03/toric-space-tog-final.pdf) |

演员根节点踩上桥面后，脚跟仍可能滑。两个演员都在画幅里时，前排演员仍可能挡住后排的脸。复看时先以作品帧率看完整动作，再循环具体的起脚、触地或受击段，观察人物和道具。当前包的 Windows 输出使用 Unity Built-in 管线，电影级皮肤、布料、路径追踪与高质量多人接触仍需各自的素材、实现和整段复测。[脚部接触与滑步清理研究](https://graphics.cs.wisc.edu/Papers/2002/KSG02/)

## 从画师的工作顺序设计地编

![David Revoy 为 Blender Studio 短片 Spring 绘制的山居日间原画，缩小显示](Examples/Spring/Spring-Reference.jpg)

David Revoy，© Blender Foundation，CC BY 4.0。导演在《Spring》山居练习里能点出屋门、崖边木栏和远山。屋门与木栏可以给演员定行走目标。远山可只给远景定轮廓。要量门口到木栏多少米，还需要给画面加标尺或放置已知尺寸的三维物体。这个工程保留原画和标注，白模由导演搭建。[原作与改动](Examples/Spring/ARTWORK.md) · [可编辑工程](Examples/Spring/SpringEnvironment.director.json)

《师父》的博物馆提供另一种起点。美术总监 Paul-Emile Boucher 把早期三维布局与 Servane Altermatt 的最终二维关键图放在一起，并展示不同展区的色调。用于导演工具时，走廊的连通、角色的位置、灯光颜色应当能各改各的。例如保留走廊与排好的走位，单独用一张室内稿调整灯色。《耻辱 2》的海湾气氛稿则将照进云层的阳光、雨幕和风尘画在同一个海湾中。远近景可以共用一张参考，局部天气和地形尺寸需要独立控制。[Altermatt 的概念原画，见 The Museum](https://www.servanealtermatt.com/sifu) · [Boucher 的制作对照](https://peboucher.artstation.com/projects/03BQ1e) · [Arkane 的 Karnaca 原画展，见 Sergey Kolesov 的 The Bay](https://bethesda.net/ja-JP/news/dishonored-2-karnaca-art-gallery)

玩家圈一块空地说“把这里腾给两个人对戏”时，适合复用两个已有方法。FocalClick 接收已有分割和正负点击，先在较大区域找对象，再围绕修改位置精修。图 2 展示了上一轮已经选好的边界会怎样被误改。Infinigen Indoors 将物体尺寸、相互距离、可达性和摆放关系交给布局求解器。前者适合修改图中选区，后者启发白模摆放。接入本项目的候选方案是先预览会移动哪些物件，再由玩家确认；给原有镜头、其他演员和未选区物件保留稳定引用。两套求解器均未集成进本次客户端。可在山居通道和室内展厅分别移动一个物件，从玩家窗口检查可走宽度、镜头遮挡、撤销与重开。[FocalClick 论文，图 2](https://openaccess.thecvf.com/content/CVPR2022/papers/Chen_FocalClick_Towards_Practical_Interactive_Image_Segmentation_CVPR_2022_paper.pdf#page=2) · [作者代码](https://github.com/XavierCHEN34/ClickSEG) · [Infinigen Indoors 论文 §3.2](https://openaccess.thecvf.com/content/CVPR2024/papers/Raistrick_Infinigen_Indoors_Photorealistic_Indoor_Scenes_using_Procedural_Generation_CVPR_2024_paper.pdf) · [作者实现](https://github.com/princeton-vl/infinigen)

## 原画怎样控制场景尺寸

《对马岛之魂》概念美术负责人 Ian Jun Wei Chiew 展示了赤岛村怎样从“医药传承、安静又有些神秘”发展到浅色石地、纸张、鸟笼、白色植物和雾。导演若喜欢这幅图，可以只借它的明度和物件密度，也可以专门参考巷子的走向。工作台里的「透视」「气氛」和「俯视」分别供这几种用法选择。比如在晴天的原稿上圈出一块亮地，导演应当能决定用它给表演留空地、给道具落位，还是只用来对照受光。这些操作会写入不同的场景属性。[作者文章，Environments 一节](https://blog.playstation.com/2020/10/26/from-brush-to-blade-the-concept-art-process-behind-ghost-of-tsushima/)

新加的「左右对照」沿用电影审片软件 Open RV 的划像操作。左边揭开导入的原画，右边保留当前舞台，推动同一个分界就能比同一处的轮廓与色块。地图和灯光共用一套等比取图，竖幅与宽幅都在摄影画幅中居中。半透明的「叠图对齐」继续用于校准镜头，逐帧导出只读取摄影机渲染。可在《Spring》山居原稿里选择屋顶轮廓练习，再用另一张画给演员试光。[Open RV 手册 §5.6.2](https://aswf-openrv.readthedocs.io/en/latest/rv-manuals/rv-user-manual/rv-user-manual-chapter-five.html) · [Blender 摄影机参考图的透明度与画幅](https://docs.blender.org/manual/en/3.5/render/cameras.html#background-images) · [划像和原画机位](Packages/com.cinematic.director/Runtime/Map/MapWorkbench.Perspective.cs)

SideFX 的 Project Titan 让作者在关卡里摆体块，建筑工具沿体块放置模块并生成屋顶。这个操作值得借到工作台里。导演先给门洞定净宽、给平台定高度，再把白模换成模块化的石门或木门。验收时可以换一套美术件，再让两个演员穿过门洞。Infinigen Indoors 的做法补上了摆放关系。它用约束描述家具靠墙、物体搁在支撑面等关系，作者的示例还演示了如何换用外部模型。两者都是后续布局设计的参考。[SideFX 制作演示](https://www.sidefx.com/tutorials/project-titan-building-tool/) · [Infinigen 论文第 5 页](https://openaccess.thecvf.com/content/CVPR2024/papers/Raistrick_Infinigen_Indoors_Photorealistic_Indoor_Scenes_using_Procedural_Generation_CVPR_2024_paper.pdf#page=5) · [外部模型与摆放约束](https://infinigen.cs.princeton.edu/docs/latest/StaticAssets.html)

在 0.2.0 发布客户端下载包中打开空白 24 米方台，通过「地图 → 选俯视图」导入含有一个直径 192 像素圆池的横图。点击生成地形，从俯视镜头看，圆池变窄。保存工程后沿中心两轴数底格，1024 × 512 像素横图得到 4.5 × 9 米，512 × 1024 像素竖图得到 9 × 4.5 米。若让长边占 24 米并保留原比例，两次都应得到 4.5 × 4.5 米。偏差出在从底格到世界的换算。导入页确认生成地形后替换整张底图，另画的区域与路线仍由作品保存。[客户端试验、两份可编辑工程和测量脚本](Examples/Verification/MapAspect/README.md) · [源图采样](Packages/com.cinematic.director/Runtime/Map/MapReference.cs) · [场景米数换算](Packages/com.cinematic.director/Runtime/Map/MapData.cs) · [材质边界取样](Packages/com.cinematic.director/Runtime/Map/MapSurfaceBoundary.cs)

0.2.1 的「图幅与标尺」让导演给俯视图填写长边米数，也可以在图上点一段已知距离。假设 1024 × 512 像素的图里有一座长 128 像素的桥，作者指定桥长 3 米，整图长边就是 24 米、短边是 12 米。导演可在平面图上点放图心，随后检查舞台视口的黄框，再按「用这张图生成地形」。源图上的示例点与局部标注始终用图像坐标，地表网格按舞台格心反查源图并写入分类。地形渲染、碰撞和走位读取同一份场地分类。移走底图后，露出的部分来自该图导入之前保存的底格。世界中的道路、摆件和圈改仍可各自移动和撤销。[像素覆盖与格心换算](Packages/com.cinematic.director/Runtime/Map/MapImageFootprint.cs) · [GDAL 像素坐标定义](https://gdal.org/en/stable/tutorials/geotransforms_tut.html)

旧工程重开时保留原来的形状。若主动切到「保持原图比例」，旧工程用自身保存的缩略图恢复长宽比。新图保存原始像素尺寸和内容指纹，重新选择同一个文件可以接着改原有标注。同名而内容不同的图会获得自己的标注；旧图在舞台上已经生成的原始分类可作为它的底层。地图目前使用 64 × 64 个地表类别格，24 米舞台上每格宽 0.375 米。原图像素很多时，细沟和窄路仍可能小于一个分类格。透视原画则通过参考相机、已知尺寸或多视角对应点定位。日照和材质稿可以单独用作美术参考。[导入与标尺 SDK](Packages/com.cinematic.director/Runtime/Map/MapWorkbench.Reference.cs) · [fSpy 相机匹配](https://fspy.io/)

Guerrilla 的 Gilbert Sanders 在 GDC 的植被报告里把局部稳定和确定性列为美术可控的摆放要求。对导演工具，可以用一个很直接的操作检验它。锁定远景的一棵树，圈出两人表演的空地，把原先挡住手臂的灌木移开，再撤销。固定一个机位看，被圈中的灌木应移走又回来，远景树的位置和已经排好的镜头应能逐项对上。这个试验也适用于室内布景和岩石，是后续 PCG 局部重算的验收用例。[GDC 制作课件](https://media.gdcvault.com/gdc2018/presentations/gilbert_sanders_between_tech_and.pdf#page=8) · [2017 GDC 摆放系统](https://www.gdcvault.com/play/1024120/GPU-Based-Run-Time-Procedural)

## 从概念原画生成可修改的三维场地

《Spring》制作组先用草模讨论分镜中的空间，画师又在草模基础上绘制环境设计。Sucker Punch 的环境原画也要经过关卡、模型与灯光团队，导演需要在立体空间里保留画面中重要的遮挡、站位和光线。参考板因而为每一张图记录其用途。为一张图搭好的墙体可以随时换模型，再从另一位演员的站位看看墙是否挡脸。晴天雪山、傍晚屋顶、室内色稿都能放入同一个工程。[《Spring》制作记录](https://studio.blender.org/blog/spring-meet-spring-autumn/) · [《对马岛之魂》概念设计师的制作记录](https://blog.playstation.com/2020/10/26/from-brush-to-blade-the-concept-art-process-behind-ghost-of-tsushima/)

Criminisi、Reid 和 Zisserman 在《Single View Metrology》中说明了怎样借参考平面的消失线和已知量，从一幅透视图读取相对度量。fSpy 的示例由用户指定瓷砖宽度，`solve1VP`、`solve2VP` 分别处理给定和待估镜头参数的情况。当前单图窗口借用这种标注方式，在 C# 中用居中针孔相机、水平地面和直立盒体直接求交。已知尺长与镜头不足以决定被挡住的进深，导演可以给它一个米数并翻转延伸方向。工程保留这些选择。求解器按导演标出的可见边角回投误差提示调整；手绘的弯柱、斜墙可以另搭体块。几何对照使用真值已知的横幅、竖幅，普通窗口另外用了两幅作者原画。[论文](https://www.microsoft.com/en-us/research/publication/single-view-metrology/) · [fSpy 标尺与镜头教程](https://fspy.io/tutorial/) · [fSpy 求解源码](https://github.com/perarnia/fSpy/blob/master/src/gui/solver/solver.ts) · [工作台实操](Examples/Verification/SingleViewArt/README.md)

替换模型时，`MapWorkbench.SetReferenceBlockArt` 接受编辑器和宿主共用的体块编号与素材编号；`RegisterPlacementPrefab` 登记项目自己的静态模型。作品里保存原画、标注、体块与素材引用，因此换一个建筑可以继续使用已排机位和既有方盒碰撞。玩家从磁盘任意拖入 GLB 属于下一步的素材导入工作。Unity glTFast 的 `GltfImport.Load` 将读取资源与实例化分开，可在两份宿主拿带贴图材质、不同原点和层级缩放的模型复测。还需把同份模型交给离线电影进程，检验消失的材质、纹理和许可证能随作品重新定位。[体块换模入口](Packages/com.cinematic.director/Runtime/Map/MapWorkbench.BlockArt.cs) · [glTFast 运行时导入文档和源码示例](https://github.com/Unity-Technologies/com.unity.cloud.gltfast/blob/main/Packages/com.unity.cloud.gltfast/Documentation~/ImportRuntime.md)

给同一场戏上传正面的环境关键图、侧面的局部稿和另一张阴天色稿时，导演先选哪张定构图、哪张只借光。混元 HunyuanWorld 1.0 的公开实现可以由一张图补全全景、估计深度，再逐层输出 PLY 网格，适合用来提议远景和较大的布景体块。原画没有画出的背面是模型推断。假设两张桥头原画画出了不同的跨度，让两位演员从桥下穿过之前，编辑器仍要为导演保留可调整的米制桥面、净高和支撑面。制作候选网格、为游戏制作可行走的碰撞、保存导演确认的多视角地标是三项可分别测试的工作。当前版本已能绑定参考机位、从图上点放物件；混元模型尚未接入。本地或服务部署还要分别核对模型及上游 FLUX 组件的授权。[论文](https://arxiv.org/abs/2507.21809) · [作者的分层导出入口](https://github.com/Tencent-Hunyuan/HunyuanWorld-1.0/blob/57fa9f3a79eae1079c279968cdb9d82c75fa7c86/demo_scenegen.py#L62-L86) · [腾讯社区许可](https://github.com/Tencent-Hunyuan/HunyuanWorld-1.0/blob/57fa9f3a79eae1079c279968cdb9d82c75fa7c86/LICENSE)

Lochner 等人的交互地形工具允许创作者勾勒山脊、河谷、断崖和平台，再选地貌。推理代码输出 16 位高程图，保存对应参数。作为后续编辑器功能，导演可以在俯视图圈一块河岸，画两个小平台，在三维里审阅坡的变化。一块区域重新生成后只把圈选的高度写回，圈外已有建筑、演员路线和机位继续引用原对象。用同一份高程生成可见地表与碰撞，再测演员能否走上坡、穿过桥洞。悬挑和桥洞需要独立几何。论文记录了小幅改线也会引起其他地方变化，这是用保存前后高程逐格验证圈外区域的依据。此模型尚未随工作台安装，代码和权重的再分发条件应分别核对。[论文与操作图](https://diglib.eg.org/server/api/core/bitstreams/7c487a7c-ab6a-4b25-a3c7-4cb07addc89c/content) · [高程推理与导出](https://github.com/Arches-Team/Interactive-Authoring-of-Terrain-using-Diffusion-Models/blob/50a212b33fd21630b95966315f0cfe10728ff71a/terrain_diffusion/models/diffusion/inference.py#L150-L192) · [代码许可](https://github.com/Arches-Team/Interactive-Authoring-of-Terrain-using-Diffusion-Models/blob/50a212b33fd21630b95966315f0cfe10728ff71a/LICENSE)

### 多张参考图怎样参与一次修改

David Revoy 为《Spring》先读故事，在同一轮前期制作中分别画角色、环境和复杂动作的彩色分镜。导演可以用雪山全景定屋脊在画面里的高度，用室内稿设计屋内陈设，用阴天下午的色稿指定一场戏的光。只有确实画了同一处建筑、而且能认出同一处墙角的两张图，才适合用来交会这个点。工作台已有对应入口。在两幅绑定机位的图上给同一墙角取名后，`TryLocateReferenceMark` 返回三维位置、两条视线最近相距几米，以及投回每张图偏了多少像素。导演可以据此重选标记，或把那张稿留作气氛参考。[画师的前期记录](https://www.davidrevoy.com/article337/spring-preproduction) · [双视角测点的实现](Packages/com.cinematic.director/Runtime/Map/MapWorkbench.Landmarks.cs)

若参考图是同一布景的多张照片，Wang 等人的 VGGT 值得试作自动标记候选。`VGGT.forward` 接受图像和可选的像素点，返回相机、深度、点轨迹及相应置信度。接入试验可把建议画在原图上，等导演确认后，用作品标尺统一尺度，再把选定点写回已有标记。用一组真实多角度照片测留出机位的偏差，另用两幅有意画错同一屋檐的手绘稿检查冲突提示。论文结果尚不能给手绘稿的米制误差背书。当前客户端使用导演标点，未加载 VGGT。若接入，需单独选择作者标明可商用的权重并核对适用条款。[CVPR 论文与实验](https://vgg-t.github.io/) · [模型源码和输出字段](https://github.com/facebookresearch/vggt/blob/main/vggt/models/vggt.py#L25-L45) · [权重发布说明](https://github.com/facebookresearch/vggt#updates)

Guerrilla 在《地平线：零之曙光》的 GDC 演讲里演示了美术画出林线和重定道路后，摆放规则怎样生成周围的环境。对导演最直接的操作是圈出空地、拖远一段路、钉住镜头前的那棵树。可以把这些意图保存在作品里，允许玩家或 AI 修改其中一项，再按新路径和可用区域布景。验收时用完全不同的两份工程，一份在坡地改路，一份在院落中腾出演员通道。逐项查通行、可见布景、手工摆件和旧镜头，并检查撤销。林线规则、手工锁定及自动重排的整套流程仍需实现并实测。[Guerrilla 原讲与完整幻灯片](https://www.guerrilla-games.com/read/gpu-based-procedural-placement-in-horizon-zero-dawn)

### 圈选细通道时保留原画轮廓

在 0.2.4 的 24 米舞台上，俯视底图每格宽 0.375 米。地编有两次取样。`MapReferenceCorrections.SelectPolygon` 先按原图格心取样，并且只留下格号和用途。`MapImageFootprint.Project` 随后在舞台格心回查原图。窄标记可能两次落空，甚至会出现原画标注已经保存、舞台没有一个格发生变化的情况。用两张不同尺度的地图和实际编辑窗口记录修前行为，后续原图轮廓编辑器可以沿用同一组操作复测。[窗口与修前基线](Design/ReferenceContours/Regression/) · [当前圈选源码](Packages/com.cinematic.director/Runtime/Map/MapReferenceCorrections.cs) · [图幅投影](Packages/com.cinematic.director/Runtime/Map/MapImageFootprint.cs)

Krita 的矢量层允许用户重选形状并拖节点。GDAL 分别实现多边形填充与边线经过的格，手册给出格心采样和所有相交格的对照。这两种参照有不同用途。下一版建议让作品持有原图上的轮廓，用它驱动米制边界查询，并把按格生成的色块当成预览或其他粗略用途。只把采样策略改成「碰到就涂整格」，会把窄渠增宽。文中方案保留旧工程格标记，并描述如何在改图幅标尺后复测地形、走位和镜头。[设计与两幅实机截屏](Design/ReferenceContours/ReferenceContours.pdf) · [可编辑图稿](Design/ReferenceContours/ReferenceContours.tex) · [Krita 节点编辑](https://docs.krita.org/en/user_manual/vector_graphics.html) · [GDAL 光栅化示意](https://gdal.org/en/stable/programs/gdal_vector_rasterize.html) · [GDAL 填充源码](https://github.com/OSGeo/gdal/blob/master/alg/llrasterize.cpp)

## 换地形后怎样挑下一步动作

同一段群戏从空场挪到有水的场地，导演仍然想保留出招时刻和镜头。要让演员自然走到原定位置，有两个能分别验证的问题。先沿导演画的路线查询每一步有无支撑、可走的宽度和高度变化；再比较脚落地后的滑移、重心和转身。前一项可以用当前运行时逐帧复测。后一项需要测量骨骼与实际表面，并在原速影像中核对。[换场工程与两次实际输出](MAP_SCALE.md#同一段六人群戏换一处场地)

Holden 等人的《Learned Motion Matching》第 3 节给出了传统动作匹配的一个可复现基线。查询包括接下来几个时刻的位置和朝向、当前两脚的位置与速度，以及髋部速度。作者示例的 `database.h` 把按帧保存的特征与接触状态放进动作库，`controller.cpp` 在播放时查找合适的帧并过渡。用于本工具时，未来轨迹可取自导演画的路径；落脚处的地表来自当前舞台；匹配目标和调试显示可以共用这两份输入。它适合作为新动作库的实现依据，加入运行时前还要在两种骨架、斜坡和转弯上量滑步。该仓库代码采用 MIT，作者单独注明原始动作数据为 CC BY-NC-ND 4.0；对外分发的商业演示需另选有相应授权的动作数据。[论文 §3](https://theorangeduck.com/media/uploads/other_stuff/Learned_Motion_Matching.pdf#page=3) · [数据库源码](https://github.com/orangeduck/Motion-Matching/blob/main/database.h) · [控制器与数据许可说明](https://github.com/orangeduck/Motion-Matching#learned-motion-matching)

作者还在《Code vs Data Driven Displacement》中演示了锁足与逆运动学的适用范围。脚触地时记录落点，支撑期间让这只脚留在原位；演员推着墙仍继续播走路时，要回到轨迹、速度和动作选择检查。AI4Animation 的《Neural State Machine》把目标物体的形状、位置与交互动作联系起来，可参考其中同一角色对不同座椅和门的接近方式。这里保留为后续表演工具的研究依据。[锁足演示及实现](https://theorangeduck.com/page/code-vs-data-driven-displacement#sliding-and-foot-locking) · [作者的交互样例](https://github.com/sebastianstarke/AI4Animation/blob/master/AI4Animation/SIGGRAPH_Asia_2019/ReadMe.md)

同一仓库的原版客户端已经有逐帧匹配的实现。`DirectorLocomotion.At` 按排演帧缓存选择，改走位后重算；`Choose` 比较前方轨迹、转向、速度、双脚位置和接触标志。其动作目录包括起步、不平地面和收步的 BVH。移到可安装的 SDK 时，值得复用的是特征计算与动作选择，以及倒带必须选回同一源帧的测试。原实现直接读取原版演员、走位轨与动作库，0.2.1 可移植客户端则在 `CastPerformer` 中按行程和速度混合已注册剪辑。要验证移植是否有效，应从同一导演工程在平地、斜坡和急弯分别读出所选源帧、脚接触时段与相对地面滑移，再比较换骨架后的整段原速回放。[原版匹配器](../Assets/Runtime/DirectorLocomotion.cs) · [原版动作目录与出处](../Assets/StreamingAssets/Locomotion/catalog.json) · [0.2.1 剪辑播放器](Packages/com.cinematic.director/Runtime/Cast/CastPerformer.cs)

针对高低地形，要另读原版的 `TerrainMocapMatcher.Select`。它从工程登记的 BVH 取出有双腿映射的动作，通过 `ActorMotionRetarget.Binding` 在角色身上测量，将其按 24 Hz 索引成根部和左右脚的样本。`Choose` 同时读取导演路线与布景；`BlendWalking` 再把所选动作应用到当前骨架。迁到可移植客户端时，地面查询可以使用正在排演的宿主舞台，并需在换地形后重新验证已缓存的源帧选择与倒带。这个依赖与前述仅按轨迹和姿态选帧的实现有别。[地形动捕选择器](../Assets/Runtime/TerrainMocapMatcher.cs) · [角色骨架重定向](../Assets/Runtime/ActorMotionRetarget.cs)

在 0.2.1 的独立 Player 中，Einar 和骑士都有可查询的鞋底锚点，均使用 Generic 骨架。播放器给两人的走路片统一按每个周期前移 1.35 米。用左脚低位后摆区间推算周期距离，再用未参与拟合的右脚检查，两个模型得出不同结果；放宽支撑区间后，骑士的一组结果反而加重了滑移。这支持给导演提供按角色、按剪辑测量步幅并试播的操作。自动校准和最终锁足效果还需从真实动作判断。[两种角色的逐脚实测、反例与复测入口](Examples/Verification/GaitCycle/README.md)

## 电影导出与普通工作台的渲染管线

在 Windows 独立 HDRP 17.2 宿主里，先固定机位、材质和曝光，分别记录光栅、路径追踪 1 次与 32 次采样，再让物体运动一周。按 24 fps 导出时，每个作品时刻实际累积 8 次后才推进。与第一帧相同的姿态重拍后像素一致。实验尺寸为 384 × 216，使用不透明金属、普通漫反射和一件透明折射材质。用于电影出片时，还需要独立检查人物蒙皮、头发、布料、透明技能粒子、拖尾和快门取样。原版 Studio 还保留了自己的计算着色器追踪器，移植前需核查收集的是当前排演场的几何和材质，以及形变如何更新。可安装工作台本次发布保持现有的 Built-in 预览和出片。[实测图、影片及复测源码](Tools/VerifyFilmLighting/README.md) · [原版场景收集](../Assets/Runtime/TraceScene.cs) · [Unity 17.2 路径追踪限制](https://docs.unity3d.com/Packages/com.unity.render-pipelines.high-definition@17.2/manual/path-tracing-limitations.html)

0.2.4 已把 HDRP 17.2 独立电影进程接到工作台的「镜头」页。上文的静物实验是早期原型。现在可以从普通工作台送出实际导演工程，选择每帧采样数，并在渲染期间继续工作。路径追踪推进到指定样本后才输出本帧；相机、场景光源和人物取自作品快照。双人排演已用于检验高采样时的残影，六人帧另外核对 3840 × 2160 的输出。长镜头动态验收与单帧清晰度分别记录。[电影组件机制与材质约定](Tools/FilmWorker/README.md) · [原始六人帧及采样记录](Examples/Verification/FilmClient/Ensemble-UHD.json)

## 早期双人试拍

下面记录初版《潮岸交锋》发现的问题。后来在客户端重拍的海岸段落和跨地图复测见[《海风与群戏》制作记录](FILM_REVIEW.md)。

《潮岸交锋》由导演从空白 Windows 工作台排成，两个角色都使用授权的 Einar 模型。制作时录了 5 个跟拍关键帧。另一个进程打开同一份工程后，重新录制 313 帧，两次输出的平均每通道绝对差为 0.002865 个 8 位色阶。两次图片文件的字节存在差异。这个检查验证同一工程能继续排和拍，手部接触和表演质量仍要在动作中看。[完整原速段落](Examples/TideRehearsal.mp4) · [可编辑工程](Examples/潮岸交锋.director.json)

第 4 秒前后，两人的脚旁能看清道路斜边呈阶梯状。24 米海岛的 64 格分类图每格宽 0.375 米，路与草的原始高度都为零，清楚可见的是材质边缘。两份地图的树也有共同问题。海岛 10 株树高 1.12 至 1.80 米，峡谷 27 株树高 1.08 至 1.81 米，Einar 在本版本测得身高 1.795 米。相机还使用了纯色背景，片中近似这种颜色的像素占每帧画面的 24% 至 38%。下一版可给导演三个独立的操作，用米调整路肩、给不同树种设置真实尺寸、按作品设置天空和远景。换地图和机位后仍要重复看片，桥面支撑和地形碰撞也应复测。[Unity 对植被原型的设置](https://docs.unity3d.com/6000.0/Documentation/Manual/terrain-Trees.html) · [Unity Skybox](https://docs.unity3d.com/6000.0/Documentation/Manual/skyboxes-using.html)
