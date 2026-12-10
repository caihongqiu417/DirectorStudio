# 用日景原画对照舞台

![工作台灯光页的实际窗口，左侧显示山居原画，右侧显示正在试光的海岸舞台](SpringLighting.jpg)

图中山居由 David Revoy 为 Blender Studio 短片《Spring》绘制，© Blender Foundation，CC BY 4.0。右侧是另外搭建的一份海岸排演工程。将两者放在一起是为了检验导演能否借一张画的光来调整已有作品。原画中房屋的造型、屋檐背后的空间和远山距离仍由作者决定。[原画及署名](../../Spring/ARTWORK.md) · [海岸工程](../../TideCoast.director.json)

在 Windows 客户端打开海岸工程，从「地图 → 场景 → 多视图参考板」导入山居图，在「从这张原画摆景」选「左右对照」。移动滑块，停在屋檐边看线条的位置。切到「灯光 → 参考图与 AI 布光」，展开「与原画左右对照」；可以一边看画一边调整灯。保持文字框空白，单击「预览布光」使用原画取色，再点「恢复原灯光」或「采用这组灯」。用手动方向控制可以试试从另一侧照。另一个预置的山居工程带有完整原画和三个独立地标，适合从空场开始摆景。[山居工程](../../Spring/SpringEnvironment.director.json)

测试用的是 Unity 6000.2.6f2、Windows D3D11、1360 × 820 的普通客户端。1000 × 501 的原稿缩图占用了 922 × 462 像素。将分界从中点移到约四分之三时，比较已揭开的 432 × 440 像素山脊区域。早期画法把部分纹理拉伸到随分界取整的矩形，未移动区域中的单通道差异最大为 38 个 8 位色阶。改为保留完整图的绘制尺寸、只裁掉分界右侧之后，该区域全部 RGB 值一致。右侧试光区域预览前后平均相差约 34 个色阶，撤销预览后最大相差 1 个色阶。[原画绘制](../../../Packages/com.cinematic.director/Runtime/Map/MapWorkbench.Perspective.cs) · [灯光与取色窗口](../../../Packages/com.cinematic.director/Runtime/Lighting/DirectorLightingGuide.Sampling.cs)
