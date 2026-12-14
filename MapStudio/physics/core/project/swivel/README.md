# 把交接时的肘位和腕弯分开编辑

本目录保留手掌朝向和道具轨迹，让递出者改变肘弯方向。以已通过四手复核的退手版为起点，在骨长不变时绕肩腕轴旋转肘点，再分别用最短弧把上臂和前臂搬到目标方向。以最终肘位和世界姿势为准，不对每帧求得的轴角直接插值。可选的轴向扭转另外计算。肩、腕和道具保持原来的世界点。上臂与前臂分别接收世界旋转，手腕恢复原世界朝向。

新方案只写一个 EX2 交接轨，包含原版到退手版的调整和最终两骨目标。在交接帧只允许递手改肘点，接手没有修正，递手腕点必须逐分量相等。使用 player.py 把该版本与 EX1 兼容逻辑装入私有 CPU 播放器副本。涉及共享工程的接入仍需引擎团队处理。普通播放器不保证识别或保留新轨。

## 接入方式

```js
import {swivel,rehearse} from './index.mjs'
import {openReview} from './review.mjs'
const editedArm = swivel({upper,lower,hand}, radians)
const trial = await rehearse(parentBytes, receipt, {world,states,poles})
// 由独立播放器对 trial.bytes 和对照版完成采样，再校验并签收。
const edit = await openReview({original,parent:parentBytes,candidate:trial.bytes,evidence},seal)
const request = edit.preview('candidate')
// 接到用户明确确认时重新取得当前工程字节
const next = edit.commit(currentBytes,{...request,confirm:true})
```

SDK 世界米制右手坐标，关节各有位置 p 和旋转 q，四元数采用 XYZW。radians 正向绕肩指向腕的轴。来自 Unity 采集的世界坐标翻转 X，轴角取反。直臂、轴退化、轨道错帧、采样缺失和跨作品输入拒绝。preview 支持 original、parent、candidate、undo、redo。cancel 接请求的 token。reopen 限逐字节匹配的已审文件，清除旧确认。真实交接阈值和原版对照沿用 [exchange](../exchange/README.md)，并与退手版逐帧核验腕点、表面和前臂覆盖。哈希用于把审片记录绑定到输入，不能替代可信签发。以 [load.mjs](load.mjs) 的独立证据目录和校验流程为例。

## 实测与限制

本机 ZaojingReview/CinePhysics-1213/core/project 下以 exchangehost/host-i402lsz1 为原作，exchange/host-h1j4nwdn 为退手版。移肘试拍由 [armplane](../armplane/README.md) 的 pole-69jf4e8w 产生，工程在 swivel/build-ygvh76。调用实际播放器移除、撤销、重做、改时间、改走位、破坏修正轨、恢复、另存、重开及正反向取样，结果在 swivel/host-fxe6jutl。每件 24 帧每秒，共 52 帧。播放器使用 CPU 无图形模式，影片由最终手部网格和世界骨架重建。

|相对退手版|罗盘|青釉杯|
|---|---:|---:|
|F24 肘腕与中指根构成的折腕，度|97.71 → 76.30|79.14 → 64.52|
|单步腕相对前臂转角峰值，度|44.00 → 12.33|34.65 → 19.38|
|单步肘位移峰值，毫米|153.84 → 70.83|123.99 → 40.18|
|前臂世界轴向拧转峰值，度|5.73 → 9.67|4.91 → 8.14|
|腕点世界偏差最大，毫米|0.000191|0.000200|
|参与手蒙皮顶点偏差最大，毫米|9.37|9.52|

微小腕位误差不代表蒙皮不动。前臂影响了部分手部顶点。两件四手与道具共 1040 组整帧、1020 组线性帧间检查未见相交或未决。动作仍有较大折腕，不能证明真实夹持。前臂及邻近身体实采覆盖 F14–37 和 F18–38，含未改帧。两轮共 90 个整帧样本，非同侧相邻关节的 3780 组检查未检出相交或未决。自身腕肘缝存在大量相邻面和相交，另报不混入这项检查。罗盘 F31 右腕袖边与手套相交对数由 44 升至 49，手套两部分由 18 升至 23。前臂覆盖未测帧间。见 [armcover](../armcover/README.md)。

原速影片和记录在 swivel/series-o48a1o2a。source-81fbmbul 与原作比较，parent-gxjm9to5 与退手版比较。两组各四片，正反面分别播放，合计 416 帧回调，零丢帧、零超一帧迟帧。独立袖口和材质记录在 armcover/verify-82aa944b42/review-wlv3r1_9 与 swivel/surface-443b8a0683/checked-o9apzss0。

## 本地复测

从 MapStudio/physics 执行。$root 为证据 core 目录。前两条只核对已有实测。第三条只生成临时副本。新作品需重新实采、审片、登记摘要。演示用本地资产和权重未随源码分发。

```powershell
$p="$root/project"
$env:SWIVEL_HOME=$p
$src='core/project/swivel'
node --test "$src/swivel.test.mjs"
python -B "$src/player.py" verify host-fxe6jutl
node "$src/build.mjs" $p host-i402lsz1 host-h1j4nwdn pole-69jf4e8w
```

仅在私有测试克隆空闲且校验通过后，使用构建返回的新目录名。运行后原程序集自动还原。checkpose.py 读取原始素材及两份独立对照的审核结果，写入新的 series 目录。material.py 对两版使用相同手部三角面分组方式，核对 EX2 中的上版摘要。

```powershell
python -B "$src/player.py" $newBuildName play-2552dxtt
$trial="$p/swivel/$newHostName"
$prior="$p/exchange/host-h1j4nwdn"
python -B "$src/checkpose.py" $trial "$p/swivel" "$p/exchangehost/host-i402lsz1" $prior "$p/exchangecheck/report-ysqnhh_f" "$p/exchangecheck/series-k_rxxh_p/report-6rfvf2ov"
python -B "$src/material.py" $prior $trial "$p/swivel"
```
