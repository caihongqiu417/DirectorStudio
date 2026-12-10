# 导演走位的坡度与步态

演员沿作品中的走位点移动。同一条路折返时，向前抬高的坡在回程变成下坡。给外观登记实采循环后，在演员页开启「按地形选动作」，摄像机即可拍到这个变化。旧工程和未配坡道动作的外观沿用原有步态。

## 角色资产

在 `CastAppearance.terrainGaits` 中明确登记各条同骨架的 `AnimationClip`。每条选择 `Walk` 或 `Run`，填写沿行进方向的实测坡度（度）、沿承重面的速度（米/秒）、左脚首次落地在一个完整周期中的相位（0–1）。俯仰艺术偏移、动作文件名和导入顺序都不提供坡度依据。同一槽位、坡度和速度的多个片段用首项参与自动匹配，其余可各设稳定编号供导演手选。重复编号按外观报告给宿主。建议在同一组分别登记左脚触地起拍的平、上、下坡循环。

运行时通过场景已有的 `ICastGround` 确认当前承重面，并在导演路线前后各 0.18 秒取实物支撑点。两点连线给出有符号纵坡，当前位置的水平导数按此纵坡折算为沿表面的速度。同组先对相邻坡度分配权重，再在各坡度内对相邻速度插值。超过已有采集范围时保持最近端点；若只登记坡度循环且有旧 Walk/Run，则将原同槽动作作为平地样本。走跑混合、演员的步长、动作段和接触约束按原有顺序继续执行。每次求值读取当前地形，不依赖上次回放。这里选择和混合完整循环，未搜索整座数据库中任意切入的动作帧，也未进行双脚锁定。[地形和速度采样](../../Packages/com.cinematic.director/Runtime/Cast/CastWorkbench.cs) · [坡度和速度混合](../../Packages/com.cinematic.director/Runtime/Cast/CastPerformer.Gait.cs)

导演也可以在走位段里直接指定一个样本，例如整段保持急促的小步。作品在终点路点保存外观和稳定的素材编号。手选仅影响走到这个路点的运动，动作段和技能仍可覆盖它。段边使用最多 0.15 秒的淡变，短段各占半段。相邻两段都手选时直接混合两条动作；缺少所选外观或素材时，保留编号，按当前角色的自动开关继续排演。

## Einar 的 4 秒往返排演

在正常 Windows Player 中打开工程即可看完整地形、演员路线与摄影机。Einar 先上行，再顺着导演画的弧线转身下行。源素材包括 Quaternius 的平地循环、CMU 的真实上坡步行与上下台阶循环。回程的陡坡候选来自下台阶实采；包内尚缺平滑下坡的专录循环。[可编辑工程](../../Examples/Verification/TerrainGait/高地步态排演.director.json) · [24 fps 原速片段](../../Examples/Verification/TerrainGait/TerrainGait.mp4) · [动作画面索引](../../Examples/Verification/TerrainGait/TerrainGait-poses.jpg) · [原始动作和角色署名](../../Examples/Verification/TerrainGait/ATTRIBUTION.md)

| 实测场景 | 结果 |
| --- | --- |
| 可转动的支撑板 | 0° 的平地、+14.38° 的上坡、+21.68° 的上台阶、−23.20° 的下台阶，四个采集条件所对应片段的权重都超过 0.999。改为 +7.19°，上坡步行权重为 0.500。 |
| 已保存的真实地图 | 从游戏摄像机录 97 帧，路线实测 −13.99° 到 +15.06°。回程下台阶样本的最高权重为 0.570。重开工程，按反向顺序取相同时间，演员根及左鞋标定点的差均为 0 米。 |
| 时间线、现场改动 | 在同一时刻圈改地形，读数由 0° 变为 +13.56°。两个相邻手选段在公共边界各有 0.5 权重；再查倒带、缺少手选样本、无支撑、关闭自动、动作段覆盖和右掌约束，结果均通过。 |
| 鞋底标定点与地面 | 每帧分别比较两只鞋的标定点与各自正下方的地形碰撞表面。两者中较低的一只在第 1 帧低于地面 7.92 厘米，在第 76 帧高于地面 6.11 厘米。说明动作选择已经随地形变化，足底接触与落脚仍需处理。这两个距离测的是鞋底标定点。 |

拍摄使用 Unity 6000.2.6f2、Windows Direct3D 11、RTX 5070 Ti Laptop。作品时刻每秒推进 24 帧，0 秒和 4 秒的姿态都进入文件。速度插值另用独立、任意选取的两条素材验证，两点中间的权重各为 0.500。[Win64 实测回执](../../Examples/Verification/TerrainGait/terrain-gait.json) · [逐帧速度、坡度、权重与鞋底数据](../../Examples/Verification/TerrainGait/frames.csv)

## 在独立 Windows Player 复测

新版地面调整使用同一份作品复拍，额外比较单开双脚调整和同时调整停步朝向。两份报告沿用相同的 84 个脚帧计算支撑误差。[双脚支撑的工程、原速对照及数值](../../Examples/Verification/Footing/README.md) · [复测命令](Footing/README.md)

同一段作品另有逐帧的靴底蒙皮测量。绑定点与靴底实际接触的位置会随脚掌滚动而分开，第 76 帧右脚分别离地 6.11 cm 和 2.17 cm。[完整原速片、左右脚定位表与复测步骤](../../Examples/Verification/TerrainGait/Soles/README.md)

安装 Unity 6000.2.6f2 的 Windows 构建支持、Python、pywin32，将 FFmpeg 放入 PATH。从有完整 Git LFS 资源的 `UnityDirectorKit` 目录运行。

```powershell
python Tools/VerifyTerrainGaits/verify.py --host <临时宿主> --editor <Unity.exe>
```

探针先在物理斜面上比较去、回程姿态，随后保持时刻不变，调整坡度、撤掉支撑面，并改选正式地图中的高地。完整 4 秒的往返路线逐帧录制，逆序重新取样脚底与演员根位置。片段、97 个原始帧、作品、逐帧 CSV 及 JSON 写入临时宿主的 `Out/Evidence`。重跑现成 Player 可提供 `--skip-build`。仅检查混合器的数学权重可另给 `--synthetic`；该模式使用有意设置的独立输入，结果写在 `Out/Diagnostic`，不能用作地形动捕证据。[Win64 探针](TerrainGaitProbe.cs.txt) · [构建脚本](verify.py)
