# 柔性物理接线状态

第二轮已将 [布绳自碰撞](self/STATUS.md)、[双向受力](couple/STATUS.md) 和 [最终蒙皮核查](skin/STATUS.md) 接到 [同一工作台](workbench.html)。在 `$HOME/Documents/ZaojingReview/CinePhysics-1213/cloth/v2/` 可直接打开打包后的 workbench.html，复现命令见 [README](README.md)。原版、改版与断开对照各自计算。四个场次共用后端，同步预测、每轮结构和接触投影、同子步柔性层间和球形刚体约束，全部修正结束后才更新速度。

## 组合验证

- 32 项测试通过。10 段轨迹共 1,368 帧，分别在中点从 JSON 快照恢复重算，逐帧比较顶点、接触、球体状态和绑定读数。另经主线 createTimeline 对四场分别跳到末帧、中点和首帧。只装入 cloth 阶段，未联跑其他五个系统。
- 有演员的 7 段共 1,134 帧，使用每人 752 顶点、1,428 三角面的原创骨骼蒙皮。每帧复测两位演员与每件布或绳。可见三角形相交以及进入绳管的面均为零。帘幕原版最小间隙 3.086 mm，代理接触不意味着手指碰到了布。不是用户角色最终资产。
- 初版绳绑在掌心，F58 有 43 个手套和露指面与绳管相交。改用手套外侧系点。断开绳球连接后，松绳曾在 152 帧碰入掌指，加掌垫胶囊后仅剩 F4、F5 的袖口附近。补随前臂运动的袖段胶囊后相交清零。以系点重排首帧垂弧并匹配整条原长，避免用第一帧把绳从手掌内部拖出。F70 绕柱绳整体伸长从初版 2.334% 变为 0.174%。手指姿态为推定，未模拟主动抓放。
- F19 同绳松弧与横段最大残余穿入为 0.00183 mm，关闭为 37.81 mm。帘布与承托绳最大残余 0.00207 mm，关闭为 40 mm。固定点误差为零。高速擦过仍可能被离散接触漏掉。
- 两根绳共同提球。0.21 kg 时球心最高 0.76072 m，估计峰值拉力 3.28 N，最大挂点间隙 0.00744 mm。只改为 0.42 kg 后球心最高 0.75501 m，估计峰值拉力 7.45 N。F75 左绳中点变化 12.44 mm。关闭时球落地，球心为 0.125 m。扩展仅独占均质球、挂点和水平地面，未求球与其他物体表面的碰撞。独立失重测试中 480 Hz 绳球角动量最大相对漂移 1.89%。
- 本轮的四场样本使用手套外侧系点。couple/ 目录内的独立基线使用原手位，skin/ 只改变系点，数字与组合版分开记录。工作台只在暂停时额外测蒙皮，离线报告测全段。CPU 软件深度缓冲，没有可供 RenderDoc 复查的 GPU 绘制事件。原速视频使用缓存轨迹，不保证实时 30 fps。

## 证据索引

- `v2/stage-results.json` 记求解峰值、时间、蒙皮最小间隙、快照复算数及摘要。各场 `*-track.json` 保存输入、配置、顶点和动态道具，`*-skin.json` 保存帧末测量。
- `v2/playback.json` 校验 18 段 30 fps 片共 2,496 帧。original 含固定、反面和运动镜头，edited 与 disabled 为同一固定镜头。以 FFmpeg 按 1 倍读速解码，保留逐帧 CRC 和抽帧图。
- `v2/ui/edit.mp4` 是隔离 Chrome 禁用 GPU 与网络后，从空工程操作四场的录屏。预览前后另存、四次撤销、四次重做、清空和重开均比较工程 JSON。屏幕录制按实际抓帧时间编码，作品帧号由主时钟控制。保留 ui/audit.json、ui/edited.json、ui/reopened.json 和对照图。

---

# 第一轮历史记录（两场代理基线）

以下限制与证据只描述第一轮，路径为 cloth/，不包含 v2/ 的实现。

已可直接导入 index.mjs，createSystem({items,colliders,...})，step(frame)、snapshot()、restore(state)。输出 channels.cloth={substeps,limited,items:[{id,kind,radius,vertices,triangles,metrics}]}，包含布面世界顶点、三角拓扑、绳折线和接触读数。接入示例见 README.md。未动主工程或引擎入口。

已按 [core 约定](../core/README.md) 对接。对两段表演分别调用主线 createTimeline.at(64、81、161、75、51、0、46)，逐项比较演员、物体、柔性顶点及度量，14 次均与独立记录相同。只装配了 cloth 阶段，未联跑其他五个求解器。

## 交付与验收

[离线工作台](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/cloth/workbench.html) · [实际编辑录屏](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/cloth/ui/edit.mp4) · [拨帘反面](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/cloth/original-panel-back.mp4) · [披肩全身](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/cloth/original-panel-front.mp4) · [牵绳绕柱](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/cloth/original-line-move.mp4) · [测量记录](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/cloth/summary.json)

- 以空工程开始，预览并确认样本。两段分别把手掌最远横坐标从 0.240 m 改到 0.135 m，把牵绳最远半间距从 0.812 m 改到 0.765 m。Chrome 禁用 GPU 和网络，实际双视口编辑、保存待确认状态、确认、两次撤销、两次重做、清空及重开均核对 JSON。保存文件在 ui/ 下，含 original、pending、edited、undo、redo、reopened。ui/audit.json 记录界面读数和浏览器抓帧时间。录屏按实际时间戳编码，浏览器掉帧不补算为物理帧。
- 每段从 F0 到 F161，30 fps，共 5.4 s。先缓存轨迹，再输出 800×450 的 16 段软件渲染 MP4。original、preview 有 front、back、move，coarse 有 front、back。用 FFmpeg 按 1 倍读速解码，校验各段 162 帧及时间基，保留 playback.json、逐帧 CRC 和抽帧图。另看 panel-focus.png、release.png 与 line-focus.png 的局部连续帧。无 GPU 绘制事件，未做 RenderDoc 抓帧。
- 7 项自动测试通过。每条轨迹都在 F63 开始前从 JSON 快照恢复新实例，比较其后全部顶点和读数。original 与 undo 的逐帧 SHA-256 一致，preview 不同。*-track.json 含完整配置、每帧输入、顶点和读数。三角索引取 config.items[].triangles，绳按点序。
- 初看演员收手，F100 右掌与自身躯干代理重叠约 59.7 mm，F0 前臂约 85.5 mm。已把起始与收回轨迹移出身体，原版和改版每帧检查两人的双手、前臂与躯干，以及上臂和前臂长度。旧轨迹和截图仅放在 initial/。下表均使用修正后的同一走位，低精度与原版只改变求解预算。

| 版本和物件 | 内部频率 × 轮数 | 最大帧末穿入 mm | 最大边拉伸 | 最大固定点偏差 mm |
|---|---:|---:|---:|---:|
| 低精度帘幕 | 240 × 4 | 0.3230 F47 | 6.128% F56 | 0 |
| 原版帘幕 | 480 × 6 | 0.00689 F49 | 3.989% F64 | 0 |
| 改版帘幕 | 480 × 6 | 0.00168 F49 | 3.106% F56 | 0 |
| 原版与改版披肩 | 480 × 6 | 0.000030 F34 | 0.591% F49 | 0 |
| 低精度绳 | 240 × 8 | 0.000575 F68 | 5.851% F74 | 0 |
| 原版绳 | 480 × 16 | 0.000178 F74 | 4.164% F71 | 0 |
| 改版绳 | 480 × 16 | 0.0000033 F71 | 0.357% F72 | 0 |

- 原版帘幕右前臂帧末接触 F46–80。F49 面 127 残余最大。手掌 F51–75 内共 23 个帧末接触，期间短暂分开。F81 前臂子步擦过但帧末分离，帘幕最大顶点位移 0.635 m，F161 降到 0.0157 m。披肩接触躯干 F31–88，最大位移 0.124 m，最后残余 0.00285 m。
- 原版绳与柱在 F32–122 内有 89 个帧末接触。F70 绳原长 1.76469 m，双手间距 1.624 m，折线长 1.80588 m，整体伸长 2.334%。改版同帧间距 1.530 m，整体伸长 0.200%。F161 原版整体伸长约 0.035%。以局部和整体伸长共同描述松紧。
- 本机 Ryzen 9 8945HX，Node 24.13，单进程单路 CPU。原版帘幕和披肩每帧求解均值 20.01 ms，P95 为 44.94 ms，绳均值 1.65 ms，P95 为 2.69 ms。不含渲染，负载会影响结果，不能据此保证实时 30 fps。

## 适用范围

碰撞按三角形或线段对演员、道具胶囊以及水平地面测量。帘幕与披肩是独立网格，绳是有半径的中心线。手掌代理到掌级，绳的两端直接绑手，绳样本只测绕柱，未仿真手指抓放和绳对身体的碰撞。没有双向反馈、柔性体自碰撞或柔性体之间的碰撞。对顶点距离仅近似抗弯。自适应离散子步仍可能漏掉极快运动。读数反映代理和数值求解残差，不能推断最终皮肤、袖口或服装网格的精度。

已核对项目内 Unity ClothSolver、XPBD 论文与 MIT 参考库。D 盘初查仅余约 17 MB。运行输出与临时目录均为 C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/cloth/。仅用 CPU 和程序构造的关节代理，无最终蒙皮或实际用户工程。
