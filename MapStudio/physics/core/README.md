# 剧情物理 · 镜头主线

六个独立系统，Node ESM 同步入口 `createSystem(config)` 返回 `step(frame)`、`snapshot()`、`restore(state)`、可选 `dispose()`。每次试拍新建实例，不共享状态。子系统不可修改输入。配置与快照按 structuredClone 隔离。每个系统都允许单独运行或替换。不要在核心依赖渲染器或宿主的场景类。

- 作品帧号 tick 为从 0 起的整数，fps 每秒作品帧数，dt=1/fps 秒，time=tick/fps 秒。按顺序采样，每作品帧调用一次，内部可再细分。跳转通过恢复前一检查点后逐帧重算。快照表示该帧结束后的状态。初始检查点在第 0 帧之前。
- 右手系，Y 向上，米、千克、秒、弧度。世界四元数 xyzw。frame = {tick,dt,time,bodies,actors,events,channels}。bodies 是含 id、position、rotation 的对象数组。actors 是含 id、joints 的对象数组，关节名映射到世界坐标三元组，可另含 hands、姿态等。ID 是稳定字符串。events 为本帧事件数组，channels 为按模块命名的详细结果。
- 每次 step 只返回需要更新的 {bodies?,actors?,events?,channels?}。身体和物件按 ID 浅合并，joints 按关节合并，事件按顺序追加。channels 只写自己名下。上一帧动态物体的位姿和有限反馈由主线桥接，不把已修正演员再叠回源动画。
- 顺序为 scene 场景采样 → actors 动作接触与适配 → grasp 意图与握持 → rigid 受力与关节 → cloth 布料绳索 → environment 水面植被地表。环境冲量与刚体失败在下一帧反馈。刚体内部可以细分，布料独立细分。暂不声称双向耦合收敛。
- 编辑仅修改独立镜头源与覆盖层，原版和候选分别计算，确认才替换，撤销重做也要预览。缓存从属于源版本与系统配置，不是工程的唯一副本。遇到未支持的交互给出诊断，保留作者动画。仅在取样时处理确定的世界状态，切相机不重置仿真。

资料起点包括 [OpenUSD 物理属性与场景](https://openusd.org/release/api/usd_physics_page_front.html)、[Rapier JS](https://github.com/dimforge/rapier.js)、[状态序列化](https://rapier.rs/docs/user_guides/javascript/serialization/)、[Small Steps in Physics Simulation](https://mmacklin.com/smallsteps.pdf)、[Maya Playblast](https://help.autodesk.com/cloudhelp/2024/ENU/Maya-Animation/files/GUID-1C6EDC8D-DA67-490E-81F1-1205336DEBD9.htm) 与 [Epic 动画回放调试](https://dev.epicgames.com/documentation/en-us/unreal-engine/animation-rewind-debugger-in-unreal-engine)。
