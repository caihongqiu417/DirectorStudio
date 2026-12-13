# 独立角色位移采样

从 SkillStudio 目录运行。需要现有 Node 依赖。核心 index.ts 无运行时依赖。

```powershell
node --import tsx --test contrib/movement/movement.test.ts
node contrib/movement/serve.mjs
```

打开[独立预览](http://127.0.0.1:49165)。选择短距突进、突进并返回或落点跃迁，输入距离，点「预览修改」，拖帧查看候选，再采用或放弃。可换位、切机位、播放以及保存工程。控件均支持 Tab 和键盘操作。选择同目录 travel.skillproject 可重开已实拍的折返。独立预览的表演选择是示例适配，主工坊可继续编辑工程。

## 采样协议

```ts
const frames = sampleTravel(
  {mode:'return', start:0.3, duration:1.8, range:3.9},
  project.actors, {frame:36,fps:30}, project.aim, collision
)
const {pose, velocity, distance, events} = frames[project.actors[0].id]
renderRoot.position.set(pose.pos.x, pose.pos.y, pose.pos.z)
renderRoot.rotation.y = pose.yaw
```

右手系，+Y 向上，yaw 从 +Z 朝 +X 为正，角度为弧度。输入是作品零秒的快照。旁观者按其初速度播放，distance 只累计本段主动位移的三维行程（米）。start 前施法者按初速度行走，start 时锁定起点和目标。aim 接受世界点或 {targetId}。返回的速度单位为米/秒。return 两程均分 duration，使用平滑起停，折返时转向。blink 在结束时一次到达，瞬移帧的速度约定为零。range 限制水平距离。interruptAt 为作品绝对秒，触发时停止并保持根姿态。起动前取消时保持角色基础运动。

query 可提供 ground(x,z,time) 返回脚底高度、sweep(actor,from,to,start,end) 返回首个允许移动比例 [0,1]、canLand(actor,at,time) 判定跃迁落点。sweep 使用传入角色尺寸的宿主负责体积检测。折返前半段遇阻会在接触点等到折返时刻。跃迁只查询落脚合法性。任意寻帧需要宿主查询可按给定时间重放。核心在每一程使用不粗于 1/120 秒的固定分段，线性插值到采样时刻，同一时刻使用同一分段。段内速度为该段斜率。

events 是截至采样时刻的历史，携带 kind 与绝对 time。直播触发消费上次时间之后的事件，回拖时重新建立消费游标。相同时间可有多个不同事件。

## 复拍

保持预览服务运行，在第二个终端执行下列命令。需要 Chrome 与 PATH 中的 FFmpeg。浏览器使用 SwiftShader。输出存入用户文档下 SkillStudioDev/contrib/movement，包括可重开工程、逐帧 PNG 和五段 MP4。

```powershell
node contrib/movement/review.mjs
```

研究中读取 three.js 的 Vector3 坐标、长度与距离接口，采用相同欧氏距离定义。读取 Unity CharacterController.Move 的位移受碰撞约束语义，以只读 sweep 比例表达宿主约束。两者均为设计参考，采样器自行实现。[three.js 源码](https://raw.githubusercontent.com/mrdoob/three.js/dev/src/math/Vector3.js) · [Unity 官方文档](https://docs.unity3d.com/ScriptReference/CharacterController.Move.html)

示例直接加载工程已有 astral、ranger 以及 Idle_Loop、Jog_Fwd_Loop。Quaternius CC0 素材在运行时等比缩放到 1.72 米。光圈由示例生成，角色文件未重新分发。原件、授权与既有改制可见[角色记录](../../public/actors/README.md)、[星织角色来源](../../public/actors/heroes-sources.json)和[巡守来源](../../public/actors/ranger-sources.json)。
