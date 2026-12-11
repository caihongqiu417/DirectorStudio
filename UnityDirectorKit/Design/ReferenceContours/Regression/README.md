# 0.2.4 原画窄轮廓的修前实测

在正式 Windows 客户端打开作品副本，从「地图 → 场景 → 调整图上各区域的用途 → 局部标注原画」选「矩形」。以下两次试验都在 1360 × 820 的客户端中完成。每次先画一条窄带，再把同样大小的窄带平移几像素。按钮告诉导演能标多少格。第二条窄带实际点了应用、保存，随后重新打开并再次保存。[两份工程的逐格读回](readback.json)

| 作品 | 拖出同样大小的矩形 | 实际按钮读数 | 应用第二条后，世界底图的变化 |
|---|---|---|---|
| 双池步道，1024 × 512 原图按标尺缩放为 17.89 × 8.94 米 | 2 × 88 屏幕像素，向右平移 3 像素 | 桥面从 0 格变成 30 格 | 4096 格中变化 0 格。30 个源标记仍保存在第 24 列 |
| 北岸工坊，512 × 320 原图沿用旧版铺满 24 × 24 米 | 108 × 2 屏幕像素，向下平移 2 像素 | 道路从 0 格变成 18 格 | 第 33 行有 18 格由地面变成道路。原图框高约合 0.20 米，一整行世界格宽 0.375 米 |

《双池步道》的镜头在右侧显示两池之间的原有走道。源图上的窄桥平移后虽然出现黄色选区，应用也新增了 30 个桥面标记，但缩放后的世界网格没有取到源图第 24 列。前后两份世界底图的哈希完全相同，重开继续保持这个结果。[原工程](../../../Examples/MeasuredWalk.director.json) · [选中 0 格](Pool-0.png) · [选中 30 格](Pool-30.png)

《北岸工坊》采用独立设计的厂区平面图，有两个蓝屋顶、一条折线通道和两块绿色区域。工程自带的六个地表示例点在测试中原样保留。旧版图幅的源格与世界格一一对应，新增道路能够保存，但对半格以内的平移依然敏感。本次把读数查到保存的地表分类，未另测这条窄带能否让演员通过。[可复开工坊工程](Workshop.director.json) · [选中 0 格](Workshop-0.png) · [选中 18 格](Workshop-18.png)

两处取样都在网格中心。松开鼠标时，`MapReferenceCorrections.SelectPolygon` 仅保留中心落在圈里的格子；`SaveMapping` 写入格号与用途，鼠标画的原始边界已经丢失。保形缩放时，`MapImageFootprint.Project` 又从每个世界格的中心取一个源格。工坊的旧版铺满模式则直接返回源格。后续地表材质、区域、路线和碰撞使用这份分类继续求值。场景内「改地形」另存世界坐标多边形，和这个原画按钮的数据不同。[源图圈选](../../../Packages/com.cinematic.director/Runtime/Map/MapReferenceCorrections.cs) · [保存与恢复](../../../Packages/com.cinematic.director/Runtime/Map/MapReference.cs) · [图幅投影](../../../Packages/com.cinematic.director/Runtime/Map/MapImageFootprint.cs) · [世界图层](../../../Packages/com.cinematic.director/Runtime/Map/MapData.cs)

下一版可保留导演画的原图 UV 轮廓，将轮廓随标尺映射到世界，供分类、着色与路面或桥面几何共同读取。仅用「碰到就填满整格」会把窄带变宽。GDAL 区分了按格心与覆盖所有相交格的规则，其矢量输入与栅格输出可作为实现参照。修后复测可以沿两条窄带的中心和两侧取世界样本，再检查碰撞与实际可通行宽度。旧档没有轮廓时可继续使用原有格标记。[GDAL 栅格化规则](https://gdal.org/en/stable/programs/gdal_rasterize.html) · [GDAL 3.11 源码](https://github.com/OSGeo/gdal/blob/v3.11.0/alg/llrasterize.cpp) · [许可](https://gdal.org/en/stable/license.html)

复测时保留三份文件，分别是初次打开的副本、点应用后保存的副本，以及重开再次保存的副本。在本目录运行以下命令，可读出源图标记和世界格的独立变化。屏幕拖动坐标与原始工程哈希保存在回执中。

```powershell
python measure.py <初始工程> <应用后保存> --reopened <重开后保存>
```
