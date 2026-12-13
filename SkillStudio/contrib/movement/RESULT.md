# movement 实测交接

入口 index.ts 导出 sampleTravel(plan,actors,time,aim,query?)，以及输入、适配器、返回状态的 TS 类型。结果按正整数实体 ID 索引。源码清单为 index.ts、movement.test.ts、preview.ts、preview.html、serve.mjs 和 review.mjs。travel.skillproject 是实际编辑、保存并重开的作品。依赖、命令和参数见 [README](README.md)。

## 实测

Node 24.13、Windows、Chrome headless 与 SwiftShader。独立严格 TypeScript 检查通过。四组独立测试通过，零失败。

|条件|观察结果|
|---|---|
|三类表演，逆序寻帧|各 64 组 30/60 fps 等时采样深度相等，角色输入序列化值保持一致|
|目标每秒移动 2 米|延迟 1 秒起动，锁定 x=6 米，结束时目标走到 8 米|
|距离上限、零位移、转身|截到 3 米，原地行程 0 米，朝向从 −π/2 转到 π/2|
|墙面 x=2 米|突进停在 2 米，速度归零，折返累计 4 米|
|坡度 0.5|半秒 x=1.5 米、y=0.75 米，行程为两分量的欧氏长度|
|0.25 秒打断|保持打断时的根位置，后续采样速度为零|
|跃迁|落点占用生成 blocked，结束前打断保持原位，成功时行程 3 米|

从空工程先采用 2.8 米折返，再在相同机位把距离改为 3.9 米。第 36 帧原折返点 x=−0.30 米，与指定落点相差 1.10 米；修改后 x=0.80 米。第 9 帧出发，第 63 帧返回 −3.10 米。全身、光圈跟进、反面均覆盖同一完整动作。镜像站位后从 +3.10 米向 −0.80 米突进再返回。按时间分布检查录像画面，并用 Chrome 以 1 倍播放至结束。每段文件含 76 帧、640×360、30 fps、2.533 秒。Chrome 报告 before、full、reverse 各丢 1 个播放帧，effect、swap 为 0；逐作品帧缓存均完整。

录像在 C:/Users/26349/Documents/SkillStudioDev/contrib/movement/，分别为 before.mp4、full.mp4、effect.mp4、reverse.mp4、swap.mp4。该目录保留各机位逐帧 PNG、保存时下载的工程以及复核图。

## 接线与限制

主会话可从蓝图位移节点生成 TravelPlan，把作品零秒角色快照、节点起动时间及目标传给采样器，在渲染角色根节点和采样挂点之前应用 pose。每帧重复使用同一输入快照。用节点编辑适配器生成 Project 候选，经 Session.propose 预览和确认。现有 createRuntime(bytes) 和 sample 入口继续由宿主调用。

独立示例借用已有技能的 release、recovery、range 及 path/action 保存表演选择，仅预览端解释这组字段。正式蓝图位移字段、自然语言解析和主入口由主会话接线。采样每次从快照重算，耗时随已经过的分段数增长；单段 duration 支持至 120 秒。地表分段线性近似，动态障碍需要可重放的宿主查询。角色示范使用现有待机和跑步动画按速度混合，未量化足底滑移。实拍覆盖折返与换位，短距突进、跃迁及碰撞适配器通过数值实测。
