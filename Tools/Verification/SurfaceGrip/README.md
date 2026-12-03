# 单手表面持握的蒙皮与物面复测

在 DirectorStudio 项目根目录运行。先准备当前版本的 Windows Player 与同一工程的 Unity Bee 编译响应文件。以下命令将运行探针的私有副本放在临时目录，结果写在 `Evidence/GripClearance`。几何库只用于离线复核。

```powershell
py -3.13 -m venv C:/Temp/DirectorGripQA
C:/Temp/DirectorGripQA/Scripts/python.exe -m pip install libigl==2.6.3 numpy
& Tools/Verification/SurfaceGrip/run.ps1 -ActorModel C:/素材/Sakurada.vrm -Python C:/Temp/DirectorGripQA/Scripts/python.exe
```

本次外部演员用 pixiv 的 Sakurada Fumiriya 原始 VRM，SHA-256 为 `a36e91b81518c59f6da0e3f34a176b79090a8c68cc6bd5fe03c1560744b283f3`。Shino、沈渡和罗盘来自客户端；`fixtures.py` 另生成一只有实际厚度和开边的青釉杯，以及一块只有腕骨的蒙皮检具。用户使用客户端无需安装 Python 或几何库。

## 三种实测量

1. `GripProbe.cs` 在 07 双人交接的第 63、76、82 帧，用 `SkinnedMeshRenderer.BakeMesh` 读取工作台最终显示的姿势。选择实际腕骨和指骨权重占至少一半的三角面，并分材质保存。统计时选择演员的皮肤材质，剔除衣袖、头发等。按腕部、五指各指节归类，掌部再用表面法线区分掌面、手背和掌侧。骨骼在这里只用于划定解剖区域。[Unity BakeMesh](https://docs.unity3d.com/6000.0/Documentation/ScriptReference/SkinnedMeshRenderer.BakeMesh.html)

2. `measure.py` 在保留现场坐标的网格上用 CGAL 计算相交三角形对。共享 UV 或材质接缝的相同几何位置以 1 微米精度连接，由每条边的邻接面数判断组件闭合性。对闭合组件，把皮肤三角形细分到最长边约 1.5 毫米，以等面积小三角形的重心估算进入实体的皮肤面积。多个实体重叠时，对每个皮肤采样记录进入单个实体的最大深度，作为脱离全部实体所需深度的下界。开放的面只报告交叉及距面 1 毫米内的皮肤面积。07 接手者第 63 帧的步长改为 0.75 毫米后，58.0098 平方厘米变为 58.0163 平方厘米。[libigl/CGAL 网格相交](https://raw.githubusercontent.com/libigl/libigl/v2.6.0/include/igl/copyleft/cgal/intersect_other.h) · [广义绕数原论文](https://igl.ethz.ch/projects/winding-number/)

3. `GripChecks.cs` 通过导演现有事务创建、撤销、重做、保存和复开单人握持区间。用独立 BakeMesh 检查蒙皮掌垫的世界位置，复查走位转身、非均匀缩放、左右手、缺指骨与交接优先；用客户端道具可见性监看获得同机位深度像素。两种放置方式比较时保留同一原手姿势，另外记录自然握持强度 0.45。

## 阅读结果

- `08单手持握实测.json` 保存各步骤验收、握点基准、蒙皮距离和同机位道具可见像素。`07表皮实测.json` 是原双人交接的几何基线。
- `08旧挂点与实面表皮对比.json` 分别列出实际抓点、受影响皮面及各部件是否闭合。原点挂与表面挂都可能得到完全可见的道具。可见度、皮面是否穿物、手指是否绕住把手需分别看。
- 手骨检具缺指时仍能放置道具。第三方手部缺少可校准皮面时，运行时报告骨架参照。单人表面持握以选定掌垫为基准，强度改变后应在近景复查其余指节。双人交接仍使用原有掌心与指尖接点。
