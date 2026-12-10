# 从两张画量同一处空间

房屋的整体比例、远山轮廓和一扇门的高度可以分别由不同的图交代。《地平线：西之绝境》概念设计师 Adriaan Stam 用低模确定体量和受光，又用等身人模、项目已有的交互轮盘核对尺寸。《对马岛之魂》概念主美 Ian Jun Wei Chiew 则以赤岛为例说明，地面、纸张、植被和雾共同传达了一个地点的情绪。导演可以只用气氛图配光，也可以指定两幅有共同细节的参考图来测空间。[Stam 的制作访谈](https://80.lv/articles/designing-concepts-props-for-horizon-forbidden-west-burning-shores-dlc) · [Sucker Punch 的场景原画](https://blog.playstation.com/2020/10/26/from-brush-to-blade-the-concept-art-process-behind-ghost-of-tsushima/)

## 导演操作

在「地图 → 场景 → 多视图参考板」添加两个角度的图。分别用「叠图对齐」调整导演相机，绑定镜头。在第一张图点同一件物体上容易辨认的细节，例如屋檐右端，然后在第二张图用「选已有地标名」选这个名称，点对应位置。

打开「两图定位」，选另一幅图和地标。视口显示地标，面板给出舞台坐标和投回两幅图各偏了多少像素。再标第二处细节就能量出两点间距。点「在地标下方地面放置」可在对应的地形或路面摆放任一已登记摆件，使用地图原有的撤销按钮。两幅手绘稿的消失点和比例可能不同，沿同一方向画的两幅图也难以确定纵深。这里给出的米数取决于导演校准机位时使用的舞台尺度。

## 投影和误差

工作台保存位于图像框边缘的两条相机坐标，并分别按透视、正交投影求每个标点的视线。两条视线交错时，取最短连线的中点，再把它投回各图计算原始像素误差。交会夹角取两条直线的锐角。位置、左右图误差、两视线间隙和交会角均可从 `MapWorkbench.TryLocateReferenceMark` 读取。`PlaceAtReferenceGround` 只在导演明确放置时写入工程。[相机画幅、视线和投影](../../Packages/com.cinematic.director/Runtime/Map/MapWorkbench.Perspective.cs) · [地标计算和工作台入口](../../Packages/com.cinematic.director/Runtime/Map/MapWorkbench.Landmarks.cs)

Lee 和 Civera 在两视图三角化论文中比较了经典中点、角误差优化和其他方法。这里采用其中的经典中点基线，以便保留两条原始视线并向导演展示误差。COLMAP 对三角化角度、图像重叠和已标定相机另有具体说明。手绘稿中的米数误差不能由这两个像素残差单独推得。[Lee 与 Civera，2019](https://arxiv.org/abs/1907.11917) · [COLMAP 官方说明](https://colmap.github.io/faq.html)

fSpy 的图像标定工作流保留原图、导演标出的线和解算相机。COLMAP 在增量三角化中按重投影误差检查一致性。这两点分别对应工作台中的「描边估焦」和「两图定位」。运行时复用工程原有相机、标记、摆件和撤销，额外依赖为零。[fSpy 源码与文件格式入口](https://github.com/stuffmatic/fSpy/blob/develop/README.md) · [COLMAP 增量三角化源码](https://github.com/colmap/colmap/blob/main/src/colmap/sfm/incremental_triangulator.cc)

独立 Win64 测试中，两台透视相机测得 1.600001 米，已知柱高为 1.60 米。混入一台正交相机时，离地顶点与真值相差 0.000127 米。给第二张图的标点竖向偏移 16 像素，估计点投回两图分别差 6.49 和 7.95 像素。另在普通工作台中手动点偏顶端，界面分别显示 22.6 和 18.1 像素。撤销、保存后与初始地图逐字段一致。[独立数值](../../Examples/Verification/ReferenceLandmarks/measurements.json) · [测量窗口](../../Examples/Verification/ReferenceLandmarks/measure.png) · [放置路标](../../Examples/Verification/ReferenceLandmarks/placed.png) · [手动点偏](../../Examples/Verification/ReferenceLandmarks/mismatch.png)

## 复测

从 UnityDirectorKit 目录运行。测试由独立 Windows Player 拍下两张已知机位的图，第一张从 640 × 360 的中心裁取 480 × 360 像素。用 Unity 自身的相机投影产生独立真值，测量离地地标，再改一个图中标点、撤销、换正交相机、移除原道具、另放一个摆件并重开工程。原画实操和数值校验分别保留。[可复编量测](LandmarkProbe.cs.txt) · [《Sintel》实画](../../Examples/Ishtar/ARTWORK.md)

```powershell
python Tools/VerifyReferenceLandmarks/verify.py --editor "$unity" --out "$env:TEMP/director-landmarks"
```

## 单张主视图起白模的候选操作

如果导演只有一张街景，可以让他在图里画地平线，再沿地面画一条已知长度的边，例如两米宽的门槛。沿用当前视角时，第一点就能充当舞台原点，门槛能定义舞台的一条轴。点出底面三个角，再把屋顶拉高，就得到可继续调整的体块。若画里能找到两组相互正交的水平直边，可用它们估焦；若背面被屋顶挡住，深度需要导演自己拉。建筑有几个不同的透视中心时，可把各局部用作造型参考。这个交互方案尚未进入发布的工作台。[fSpy 作者示例](https://fspy.io/tutorial/) · [SketchUp 的 Match Photo 操作](https://help.sketchup.com/en/sketchup/matching-photo-model-or-model-photo) · [Criminisi、Reid 与 Zisserman 的单视图量测](https://www.microsoft.com/en-us/research/publication/single-view-metrology/)

一个独立数值试验采用 1280 × 720 的针孔图像、中心主点、方形像素、同一地平面、已知两米的地尺，且可看到代表进深的棱边。在理想标点下恢复出 3 × 2 × 2.4 米的体块。对每个端点独立加入正负 1.5 像素均匀扰动，500 次中深度的第 5 至 95 百分位为 1.82 至 2.19 米。图上的线段和机位决定了误差；这组范围只适用于该合成例子。复现需 Python 和 NumPy。[数值试验](single_view_check.py) · [原始结果](single_view_result.json)
