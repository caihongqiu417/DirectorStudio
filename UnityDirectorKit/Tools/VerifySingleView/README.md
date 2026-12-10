# 单张透视图生成米制体块

导演在原图上给出地平线、同一水平面上的一段已知长度和物体的几条边。程序把尺的起点放在指定舞台坐标，让尺指向舞台局部 +X。手工指定原图垂直视角，或从原图中两组互相垂直的平行棱估焦。底面尺寸由射线与地平面的交点得到。高取自选中底角向上的竖线；侧面被遮挡时可手填深度并翻至另一侧。焦距、原点、全局方位或被遮住的形状不能只凭一张无标尺画作唯一确定。[fSpy 作者教程](https://fspy.io/tutorial/) · [Single View Metrology 原论文](https://www.robots.ox.ac.uk/~vgg/publications/2000/Criminisi00a/criminisi00a.pdf) · [SketchUp Match Photo 的选图条件](https://help.sketchup.com/en/sketchup/matching-photo-model-or-model-photo)

原图点坐标以左下为 (0,0)。第 0–1 点为地平线，第 2–3 点为地尺，第 4 点为共同底角，第 5–6 点分别为宽端、深端，第 7 点位于底角正上方。舞台局部 XZ 用米，体块底部在尺面标高 `planeY`。物体局部宽轴为 +X，深轴为 +Z。已有立面白模照常跟随脚下地面。误差用原图像素表示，代表所点的顶点、侧角与直角盒重新投影之间的差值。偏离主点的裁剪、鱼眼、拼接或自由透视画法都可能给出错误米数。已绑定正交或已知偏轴相机的输入会说明原因；一幅无机位参数的画无法自动判定这些情况。原图脚点须和地平线相隔超过 2 像素，临近地平线时深度尤其敏感。

`MapWorkbench.GetSingleViewDrawing` 返回草稿副本。SDK 通过 `SetSingleViewDrawing(viewId,drawing,blockId,out reason)` 保存当前编辑对象和标点，空块号代表新草稿，原重载会沿用当前关联。`TrySingleViewBlock` 预览估量结果，`ApplySingleViewBlock` 新建或原位更新。所属参考图以及体块各保留一份标点；修改草稿后可以取消或撤销，重新打开也能继续编辑同一块。单张图上可以建立多个独立体块。[标点与数据](../../Packages/com.cinematic.director/Runtime/Map/MapWorkbench.SingleView.cs) · [射线、米制标尺与体块测量](../../Packages/com.cinematic.director/Runtime/Map/MapWorkbench.SingleViewGeometry.cs)

用 `RegisterPlacementPrefab(id,label,prefab)` 登记宿主静态模型后，调用 `SetReferenceBlockArt(blockId,id,out reason)` 将可见网格和材质装入同一体块。传空 ID 即恢复白模。模型按包含所有可见高精度（LOD 0）静态网格的局部外框，沿三个轴分别适配，原型比例与体块比例不同会产生拉伸。换装后箱体碰撞保持原状，开孔或台阶的精细形状仅供视觉表现。宿主缺少对应素材时先显示白模，保留作品中的素材 ID，日后重新登记会恢复外观。内建的尖顶石楼和石阶来自 Kenney Castle Kit 2.0，CC0。[外观与碰撞实现](../../Packages/com.cinematic.director/Runtime/Map/MapWorkbench.BlockArt.cs) · [模型授权](../../Packages/com.cinematic.director/Third%20Party%20Notices.md)

## 复测

在 `UnityDirectorKit` 目录执行以下命令，替换为本机 Unity 6000.2.6f2 及专用临时宿主路径。需要 Windows、Python 3、Unity Windows 构建模块与可用 D3D11。测试通过正式运行包的公开接口驱动独立 Player，原图和对照像素都来自 Unity 相机。

```powershell
python Tools/VerifySingleView/verify.py --editor D:/ProgramFiles/Unity6.2/Editor/Unity.exe --host C:/DirectorRelease/SingleViewBlock/Host
```

首次进程从空场分别渲染已知宽、高、深的体块。横图亲自设置 49° 原图垂直视角，竖图用 4 条源图棱估计视角。脚点和顶点直接投影成无噪声测试标记；读回实际场景的 BoxCollider 并从独立相机重投影八角。随后沿用同一块和机位，先挂尖顶石楼，再换石阶，恢复白模、撤销，核对像素和碰撞对象。额外登记一个带自身碰撞与刚体、偏心及旋转子层级的宿主原型，分别在已登记与未登记的宿主重建。

第二个独立进程重开两份影片工程，读取草稿和外观，更新同一块，取消另起草稿。另读一份省略草稿体块号的旧格式作品，手工指定已有块进行更新。再验证错图关联、正交输入、偏轴主点及经过平移旋转的宿主。输出位于临时宿主的 `Output`，包括原画、各外观的完整 PNG、可编辑作品和两个 JSON。输入误差或自由透视画法造成的真实误差，可在实际制作中用分开机位再次核查。[复测结果](../../Examples/Verification/SingleViewBlocks/Geometry)

## 手点误差与焦距假设

独立的合成针孔算例固定画幅 1280×720、焦距 930 像素与地尺 2 米。对四条估焦线、尺及体块端点每一轴分别加入 −1.5 到 +1.5 像素的均匀扰动，随机种子 18，重复 500 次。2 米进深的第 5–95 百分位约 1.82–2.19 米，这个范围只适用于这组构图和扰动。另固定同一原图地平线和 2 米地尺，直接代入 600、930、1500 像素三种焦距，得到约 1.50、2.00、2.77 米进深，说明地平线与地尺本身不能确定焦距。运行 `python Tools/VerifySingleView/sensitivity.py` 可独立重复，需要 NumPy。正式 Player 的几何误差另见上述 Win64 复测。[扰动结果与条件](../../Examples/Verification/SingleViewBlocks/Geometry/perturbation.json)
