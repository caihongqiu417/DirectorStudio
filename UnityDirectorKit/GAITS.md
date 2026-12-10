# 在走位上排步态

玩家在「演员」选择角色，点「步态与步幅」。步行和跑步沿用同一条已排好的路线。演员在指定时间抵达路点；这里调整的是在这段距离里迈几步。数值表示从一只脚落地到同一只脚再次落地，演员前进了多少米。缩短这个距离，同一路段内步频就会上升。

在「步行」填入米数，点「应用步幅」，拖回起点，再以原速播放。也可以点「从鞋底测步幅」。工作台用当前角色的基础动作分别量两只鞋，点其中一个候选值才会写入作品。「恢复默认」只移除该演员、该外观、当前走或跑的覆盖。换一个演员仍可单独排，换回之前的外观可以找回原先的步幅。原版的步行默认值是 1.35 米，跑步是 2.4 米。

测量用一份保留骨架比例、Avatar 和鞋底锚点的骨骼副本，在一个动作周期内按 240 个区间读取曲线。分别从每只脚位置最低的 35% 区间取向后的位移，估算该脚承重时角色应当向前走多远。这里得到的左右两个值是试播起点。蹲低、脚尖蹬地或腾空都可能改变结果。对骑士的一次独立测量中，平均滑速变小，均方根滑速却上升；因此要在落脚、蹬地和转身时看完整动作。[独立步幅研究及反例](Examples/Verification/GaitCycle/README.md) · [Daniel Holden 的脚滑与锁足示例](https://theorangeduck.com/page/code-vs-data-driven-displacement)

## 地形怎样参与选动作

有地形动作的演员会显示「按地形选动作」。新加入的演员默认开启。工作台沿这位演员实际排好的走向，在当前时刻的前后查询承重面。上行、下行会读到相反的坡度。中间坡度在相邻样本间过渡，同一坡度下也可以登记不同速度的片段。导演可以移动路点或修改地形，再从同一时刻原速查看步态。旧作品保留原有的播放选择，可在面板里主动启用。

若只想指定其中一段，展开「指定一段走位的动作」，选择该段的起止时间与动作。选择写在这段的终点路点上。移动路点或改到达时刻，这条指令仍指向原来的动作。选「随演员步态」可恢复自动处理。换成另一个外观时，作品保留原引用，视口按新外观可用的动作播放；换回原外观后能继续用原选择。

## 给宿主登记自己的素材

随包 Einar 有原平地步行，以及从 CMU 数据中截取的上坡、上台阶和下台阶循环。三条采集的平均行进坡度分别约为 +14.4°、+21.7° 和 −23.2°。坡度表示该次采集的行进方向，单看坡度不能分辨同样倾角的木阶和缓坡。想给某段路指定台阶动作时，可以从该段手选。骑士可以调步幅，宿主需要为其另行登记与骨架相配的坡地片段。[转换、源帧与授权](Tools/PrepareGaits/README.md)

《高地步态排演》有一段上行和一段回程。打开工程，在「演员」选择 Einar，播放并观察去回程两边的鞋。固定时刻后修改地形，可观察当前坡度和动作权重一起变化。按 24 fps 记录的 97 个时刻中，较低的鞋底标定点在第 1 帧入地 7.92 厘米，第 76 帧离地 6.11 厘米。逐帧读数来自绑定标记，实际鞋底轮廓需要另测蒙皮顶点。[可编辑工程](Examples/Verification/TerrainGait/高地步态排演.director.json) · [完整动作](Examples/Verification/TerrainGait/TerrainGait.mp4) · [逐帧数据与复测条件](Tools/VerifyTerrainGaits/README.md)

宿主用 `CastAppearance.terrainGaits` 登记与角色骨架相配的循环动画。每项填入走或跑、沿前进方向的坡度（度）、沿地面的行进速度（米/秒）、素材的左脚接触相位和动画引用。需要让导演按段选取时，为动作填写稳定的 `id`。多个地形与速度可共用一个素材，也可以单独提供不同的动作。修改场地高差、换成室内台阶或把路径反向，都继续读取当前舞台的承重面。[资产字段](Packages/com.cinematic.director/Runtime/Cast/CastGaitSample.cs) · [地形权重与按段播放](Packages/com.cinematic.director/Runtime/Cast/CastPerformer.Gait.cs)

SDK 和工作台操作共用演员与路点的数据。下面的代码可在已取得演员和两个路点的宿主中调用；`registeredId` 是宿主在该外观登记的素材编号。

```csharp
var actor = studio.Cast.Performers[0].Actor;
actor.SetGaitCycleMeters(CastMotion.Walk, 1.4f);
actor.useTerrainGaits = true;
var arrival = actor.route[1];  // 从第一个路点到第二个路点
arrival.gaitAppearance = actor.appearance;
arrival.gaitSample = registeredId;
studio.SaveProject();
```

`CastWorkbench.TryMeasureGaitCycle` 供宿主或 AI 先读取左右鞋的估值。`CastActorData.SetGaitCycleMeters` 只写所选的步态。旧工程和关闭地形选取的演员可沿用原曲线，既有手脚接触、技能排演以及摄影机仍从同一份作品读取。[测量入口](Packages/com.cinematic.director/Runtime/Cast/CastWorkbench.Gait.cs) · [作品中的校准值](Packages/com.cinematic.director/Runtime/Cast/CastActorGait.cs)
