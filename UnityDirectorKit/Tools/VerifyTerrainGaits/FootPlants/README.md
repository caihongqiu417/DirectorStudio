# 支撑期的鞋跟与前掌固定

在「演员 → 步态与步幅」开启「双脚随地面高低调整」，即可再选择「落脚时固定脚掌位置」。适用于已经登记实际鞋型与支撑片段的角色。旧作品、新演员都可以逐人决定是否开启。给角色打手脚接触关键段时，导演指的目标最后求解。

Kovar、Schreiner 与 Gleicher 把足部支撑拆成鞋跟和前掌，按一段时间内的目标位置解算，并处理接触开始、结束时的关节跳变。他们的方法允许适当改腿长。本实现从已标定的动作混合权重读取跟掌支撑，维持骨长；超过当前腿的可达距离时允许踩点滑开。[论文与作者的动作示例](https://research.cs.wisc.edu/graphics/Gallery/kovar.vol/Cleanup/) · [作者组的求解库说明](https://research.cs.wisc.edu/graphics/Gallery/FootskateSolver/footskate.html)

导演倒带时，工作台对齐作品 24 Hz 时钟，在已混合的走位、地形步态和动作段里找这只脚的一次承重区间。参考点来自区间中间实测的跟、掌姿势。阈值从 0.32 开始淡入，到 0.65 使用全部锁定权重。前后各搜索最多 2 秒；区间缺边时保留原姿势。仅一处承重时可绕那一点滚动，两处同时承重时保留足底方向。每步根据可达性保留屈膝空间，双足的垂直调整仍由原骨盆和两腿求解器完成。更新工作台不会触发额外技能回调。[寻找支撑区间](../../../Packages/com.cinematic.director/Runtime/Cast/CastWorkbench.FootPlants.cs) · [跟掌目标](../../../Packages/com.cinematic.director/Runtime/Cast/CastPerformer.FootPlants.cs) · [固定骨长与地面](../../../Packages/com.cinematic.director/Runtime/Cast/CastPerformer.Footing.cs)

静止地面读取 `ICastGround`。带移动踏板的宿主另可实现 `ICastPlantSurface.TryCarryPlant`，按落脚时的作品秒数把世界点变为踏板局部位置，再按当前作品秒数变回世界位置，返回当前承重碰撞体。探针使用固定倾角、水平移动的箱形碰撞体。搜索支撑相位时，自动选择步态仍会读取当前碰撞面坡度，剧烈翻倾的移动平台需要另外验证。宿主未登记时间查询的刚体不参与水平固定，显式手脚约束、腾空的绝对高度仍由原有导演控制。[宿主接口](../../../Packages/com.cinematic.director/Runtime/Cast/ICastGround.cs) · [踏板与两角色测试](FootPlantProbe.cs.txt)

## 重拍与测量

准备好有 Windows 构建支持的 Unity 6000.2.6f2、Python、pywin32、Pillow 和 PATH 中的 FFmpeg。在 `UnityDirectorKit` 目录执行；第一条已准备过的独立测试宿主可以复用。

```powershell
python Tools/VerifyTerrainGaits/verify.py --host <临时宿主> --editor <Unity.exe>
python Tools/VerifyTerrainGaits/FootPlants/verify.py --host <同一宿主> --editor <Unity.exe> --frames
```

在宿主的 `Out/FootPlants` 查看保存的工程、两演员的四组实际镜头、逐帧表和数值回执。同时达到 0.65 的相邻两帧才统计同一靴跟或前掌在世界 X/Z 的位移，单位是厘米/作品帧。另查实际蒙皮最低点、摆动期高度、膝屈伸变化和反向取样误差。[测量计算](assess.py) · [本次作品、完整原速片与失败情形](../../../Examples/Verification/FootPlants/README.md)
