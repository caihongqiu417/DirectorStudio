# 剧情物理 · 镜头主线

当前版本从[四镜头离线工作台](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/studio/ensemble.html)开始。可先看[走位前后原速片](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/studio/review04/index.html)，再对照[实测与接线](studio/ENSEMBLE.md)、[整包](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/portable-MPmoQ9/CinePhysics.zip)和[磁盘缓存](cache/README.md)。走位修改后会重算接触。两件交接道具在最后一只手松开时接入刚体时间线。局部坡底另见[逐点测量](placement/mixed/terrain/README.md)。

## 早期单镜头版

先看[十段原速片和分项工程](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/index.html)，或直接进[离线工作台](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/studio/workbench.html)。在时间线点“落座”，将凳面从 38 厘米调至 48 厘米，点“计算预览”。左边保留打开时的版本，右边显示候选。点“确认”才会更新内存里的镜头。点“另存已确认版本”下载可继续改的工程。撤销和重做也先看预览，换文件会开启新历史。

## 最少接线

宿主把演员的世界坐标采样与场景交给 [bindTake](./bind/README.md)。它会分析接触区间，配置关节代理与环境探针。现有 [SDK 入口](../README.md) 提供默认工厂，可单独替换后端。以下代码以本目录为起点。

```js
import {actors,scene,createTake,createSession} from '../index.mjs'
import {bindTake} from './bind/index.mjs'

export async function stage(path,bvhText,floor,bindings=[]){
  const layout=await scene.loadScene(path,{fps:24})
  const clip=actors.readBVH(bvhText,layout.fps)
  const {take,diagnostics}=bindTake({
    scene:layout,tracks:[{id:'lead',...clip}],floor,bindings
  })
  const session=createSession(take)
  const timeline=createTake(session.project)
  return {session,diagnostics,at:tick=>timeline.at(tick),close:()=>timeline.dispose()}
}
```

用 `at(tick)` 同步读取演员、物件、事件和详细结果。支持向后拖动，离开镜头调用 `close()`。导演改走位时，用新轨道重新绑定，再调用 `session.propose(nextTake, session.revision)`。用返回的 `project` 新建时间线，算完预览后在确认按钮里调用 `session.approve(id)`，或用 `session.discard(id)` 放弃。保存 `session.project` 即可重开。抓取意图、机械铰点、布料挂点和质量等信息需要演员轨、资产标注或导演提供。诊断和跳过项应展示给用户。

## 主线实测

| 镜头 | 做过的修改 | 实际结果和边界 |
| --- | --- | --- |
| [从空白搭建坐起镜头](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/bench02/review.html) | CMU 14_31 每秒 120 次采样，按 30 帧每秒生成 524 帧，改凳高后撤销 | F11 脚尖碰球，F54 手撑，F69 落座，F329 碰帘。手撑共 19 个作品帧、27 个全权重接触样本。布料接触 105 → 102 帧。原版和撤销各帧摘要相同。布料由手臂等胶囊驱动，演员以骨架代理展示。|
| [工作台操作](./studio/README.md) | 球向 X 移 72 厘米、帘布向 Z 移 −55 厘米、F12 向上施加 0.65 牛·秒 | 碰球 2 → 0 帧，碰布 105 → 0 帧。施力前 F11 保持原样，F19 有变化。另存工程实际重开。|
| [造境船坞与真实步行](./bind/README.md) | 从既有地图抽取简化碰撞体，角色移出浅滩 3 米 | 检测 3 段脚承重。移出后脚不再碰水，箱子仍在 F7 入水。局部水底按实测深度简化。 |
| [周转箱交互](./map-example/README.md) | 横移箱子 1.2 米、关闭水力反馈、撤销 | 从 F18 松手、F26 入水变为抓空、F7 入水。24 处回拖一致。手采用球形代理。 |
| [导演片场双人交接](./handoff/README.md) | 两个现成导演工程，接手方后移 20 厘米 | 明确递出时均于 F24 交接，后移后均抓空。[表面复测](./handoff/CONTACT.md) 用归档蒙皮。2 毫米道具避让消除新增相交帧，但仍有罗盘 F19、20 和杯子 F20、21，以及手手相交，暂作候选。|

可查[主镜头完整报告](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/bench02/report.json)、[原版](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/bench02/original.take.json)、[修改版](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/bench02/edited.take.json)、[分线入口和证据](./handoff/audit/README.md)与[审片工具](./screen/README.md)。正反面视频是按作品帧率编码的缓存。断网禁 GPU 的 Chrome 在 17.48 秒内依序显示 0 到 523 帧，见[浏览器记录](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/screen02/browser.json)。不同负载下重算时间会有较大变化。尚未测目标引擎实时表现，未修改产品公共入口或原工程。

## 本机复跑

按 [SDK 说明](../README.md) 准备 Node 22.16 以上和相关依赖。以下命令在 `MapStudio/physics` 中执行。动捕输入按照[演员线说明](../actors/README.md)准备。输出使用新目录，内含空白、原版、改后、撤销、原始数值帧和确认记录。工作台另见[打包与实测方法](./studio/README.md)。

```powershell
$base = "$HOME/Documents/ZaojingReview/CinePhysics-1213"
$new = "$base/core/run-$([Guid]::NewGuid())"
$env:TEMP = $env:TMP = "$base/core/tmp"
$env:MAP_DIST = $new
node core/bench.mjs $new "$base/actors"
node core/screen/generate.mjs $new --video
node core/screen/check.mjs $new "$new/browser"
node --test --test-concurrency=1 sdk.test.mjs core/core.test.mjs core/bind/bind.test.mjs
```

Windows、Node 24.13.0 和 CPU 版 Rapier 0.21.0 下，在同次[综合复测](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/tests/release.txt)中，六线、绑定、快照、编辑和 SDK 共 160 项通过，无跳过。场景、约束或求解器版本有变化时必须重新计算缓存。逐帧相同只在同一组依赖、输入和后端下核对过。

## 系统协议

六个独立系统，Node ESM 同步入口 `createSystem(config)` 返回 `step(frame)`、`snapshot()`、`restore(state)`、可选 `dispose()`。每次试拍新建实例，不共享状态。子系统不可修改输入。配置与快照按 structuredClone 隔离。每个系统都允许单独运行或替换。不要在核心依赖渲染器或宿主的场景类。

- 作品帧号 tick 为从 0 起的整数，fps 每秒作品帧数，dt=1/fps 秒，time=tick/fps 秒。按顺序采样，每作品帧调用一次，内部可再细分。跳转通过恢复前一检查点后逐帧重算。快照表示该帧结束后的状态。初始检查点在第 0 帧之前。
- 右手系，Y 向上，米、千克、秒、弧度。世界四元数 xyzw。frame = {tick,dt,time,bodies,actors,events,channels}。bodies 是含 id、position、rotation 的对象数组。actors 是含 id、joints 的对象数组，关节名映射到世界坐标三元组，可另含 hands、姿态等。ID 是稳定字符串。events 为本帧事件数组，channels 为按模块命名的详细结果。
- 每次 step 只返回需要更新的 {bodies?,actors?,events?,channels?}。身体和物件按 ID 浅合并，joints 按关节合并，事件按顺序追加。channels 只写自己名下。上一帧动态物体的位姿和有限反馈由主线桥接，不把已修正演员再叠回源动画。
- 顺序为 scene 场景采样 → actors 动作接触与适配 → grasp 意图与握持 → rigid 受力与关节 → cloth 布料绳索 → environment 水面植被地表。环境冲量与刚体失败在下一帧反馈。刚体内部可以细分，布料独立细分。暂不声称双向耦合收敛。
- 编辑仅修改独立镜头源与覆盖层，原版和候选分别计算，确认才替换，撤销重做也要预览。缓存从属于源版本与系统配置，不是工程的唯一副本。遇到未支持的交互给出诊断，保留作者动画。仅在取样时处理确定的世界状态，切相机不重置仿真。

资料起点包括 [OpenUSD 物理属性与场景](https://openusd.org/release/api/usd_physics_page_front.html)、[Rapier JS](https://github.com/dimforge/rapier.js)、[状态序列化](https://rapier.rs/docs/user_guides/javascript/serialization/)、[Small Steps in Physics Simulation](https://mmacklin.com/smallsteps.pdf)、[Maya Playblast](https://help.autodesk.com/cloudhelp/2024/ENU/Maya-Animation/files/GUID-1C6EDC8D-DA67-490E-81F1-1205336DEBD9.htm) 与 [Epic 动画回放调试](https://dev.epicgames.com/documentation/en-us/unreal-engine/animation-rewind-debugger-in-unreal-engine)。
