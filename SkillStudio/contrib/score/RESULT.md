# Score 交接与复测

本目录独立交付。未改主 UI、公共 SDK、模型、依赖、其他会话目录或服务。独立图与实际手绘验证页可运行。完整工作台还需要主线接线，原 .skillproject 本身不能保存任意高阶图或手绘轮廓。

## 入口和文件

| 文件 | 职责 |
|---|---|
| index.ts、compiler.ts、schema.ts、validate.ts | compileScore、强类型协议、describePorts、portsOf、引用、端口、循环与预算诊断 |
| schedule.ts、world.ts、timeline.ts | 帧队列、延时、并行汇合、取消、监听、标记、召回、范围和区间索引 |
| project.ts、targets.ts、ink-bridge.ts | fromProject、captureMotion、releaseSnapshot、mapTargets、inkScore 和手绘页高度采样 |
| example.ts、demo.ts、readings.ts、sample/ | 从 Session 空工程编辑、主拍与追改，对照两种读法。echo 三件套与 charge 图及输入均可编辑 |
| score.test.ts、regression.test.ts、targets.test.ts、measure.ts、tsconfig.json | 严格编译、独立回归、同组编号交叉测试和时间测量 |
| review.ts、record.mjs、playback.mjs、cache.mjs | 逐帧复拍、原速重播与缓存帧检查 |
| ink-server.mjs、ink-check.mjs | 复用 gesture 和 brush 的独立实画页及 Playwright 验收 |
| README.md、TYPES.md、RESULT.md | 研究、复现、接口、限制和交接 |

在 SkillStudio/contrib/score 下运行。使用已有 Node、TypeScript、tsx、zod。fromProject 使用 SDK 和受信任的本地 runtime.wasm。复拍需现有 Three.js、esbuild、playwright-core、Chrome、FFmpeg、FFprobe。手绘页依赖同工作区 contrib/gesture 与 contrib/brush 的源码。没有安装包。详细用法、授权及参考见 [README](README.md) 和 [协议](TYPES.md)。

```powershell
../../node_modules/.bin/tsc.cmd -p .
node --import tsx --test *.test.ts
node --import tsx measure.ts
node --import tsx demo.ts
node --import tsx record.mjs
node --import tsx record.mjs reopen
node playback.mjs
node cache.mjs
node --import tsx record.mjs readings
node cache.mjs readings
node --import tsx ink-check.mjs
```

录屏与可重开旁文件均在 `%USERPROFILE%/Documents/SkillStudioDev/contrib/score/`。手工画图单独运行 `node ink-server.mjs` 后打开 [独立页](http://127.0.0.1:49231/)。自动验收自行启动并关闭同端口上的测试服务，两个命令分开用。

## 优先交接 · 手绘查询和阵营

主线可在预览当前候选时用 `const {score,options}=inkScore(readWork(data), audience, tracks)`，再 `const take=compileScore(score,options)`。readWork 在 gesture/ink-author.ts。field 的 UUID 等于 Skill ID 和范围预览节点 ID，图中检测节点为该 ID 加 /inside，腾空事件沿用对应 graph.behaviors 子节点 ID。预览用原 contour 的世界 XZ，检测使用同一轮廓，脚底中心在边界算内。凹多边形、反向、边界等 3362 个点与 brush.containsPoint 一致。圈选与重新描边不生成新 ID。

对话明确“其他人”传 others，“只选对手”传 opponents。手绘页默认 opponents。两者都跳过施法者和免疫者。普通 zone 保留可配置的 excludeImmune，charge 样例明确打开。不要只按图形关联目标。调用 `mapTargets(actors,take.events,launchNodeId,frame,audience)`，将 movementTargets 显式传给 sampleMovement 或 sampleKinematics，空数组表示没有命中。friendlyCues 交给允许同队表演的独立宿主。不要把空数组换成 undefined，后者会尝试最近对手。

交叉复测命令为 `node --import tsx --test targets.test.ts`。半径 2.5 米，体半径 0.4 米。18 为施法者，4 同队，66 免疫，42 距离 2.5 米，43 为 2.6 米，44 为 3.01 米。3 从 1 米向外走，91 从 4 米向内走。表内按集合比较。

| 帧 | Score 其他人 | Score 对手 | WASM 原生 field 接触 | kit 实际 launch | 显式传入映射后的 movement |
|---|---|---|---|---|---|
| 24 | 91、4、42 | 91、42 | 42、43、66、91 | 42、43、91 | 91、42 |
| 15 | 3、4、42 | 3、42 | 3、42、43、66 | 3、42、43 | 3、42 |

- 原生 field 用区域半径加角色半径，43 擦边可触发。66 只记录免疫接触。kit 继承目标时过滤同队和免疫，movement 即便显式传全员也只得 3、91、42、43、44，后者不做范围复核。手绘轮廓不能换成包围圆，不能让 SDK 再做一次默认圆形命中。
- Score 的 pos 是第 0 帧，普通 SDK 首发快照用 releaseSnapshot(actors,seconds) 从同一初始状态匀速推算。不同蓄满时间重新求值。已有工程坐标默认按首发快照处理，inkScore 无 tracks 时保持该点。移动工程应传作品绝对帧 tracks，变速和位移可从 sequence 显式 captureMotion。现有静态手绘页没有实时多人世界。
- 在 A 的空页写“蓄力的时候就亮这块，蓄完让里面的人飞一点”，鼠标圈住两人。在未采用的预览上圈选、缩小、采用。离地对象从 2、3 到 2。“蓄力太久了”只改 release 和该轮廓 wait，1.2 秒变 0.78 秒。第 36 帧变第 24 帧，保留原父子 UUID。最终 F24–39 只有 2 离地。
- 在 B 用“我想这么转”配合施法者旁的圈，参数控件先调到 3.75 弧度每秒与 1.85 米。F10 圈选旋转道具，画更长轮廓配合“这把再大点”，取消后恢复。再只画同一轮廓，图像相同。采用、保存、重开后对比像素一致，深比较仅该轮廓改变。实测通过的是画圈方案和形状修改，未单独复测草图上传或自然语言调速。
- 见 ink/wide.png、small.png、faster.png、long.png、reverse.png、ink.mp4、long.gesture.json 及同名图和输入日志。面板和选区来自 gesture，笔迹数据来自 brush。本线只用内存构建替换该独立页的播放模块。道具绘制仍由画面页处理，Score 保留引用与旋转、独立范围元数据。这里的验证页只演示静态轮廓、原地腾空和旋转视觉，未验证旋转道具的物理碰撞。

## 一般回归

- 严格 tsc 通过，独立测试 21 项通过。7 个已有工程的 1106 个作品帧倒拖与线性筛选相符。覆盖旧 link、空 graph、被动、位移、等待、护盾、消息路由、子图、同帧输入、取消、召回、范围、目标隔离、层数、延时与超限失败。未测联网、任意脚本或动态模型。
- 本机 AMD Ryzen 9 8945HX，Node v24.13.0。重开实录样例 33 节点、31 条显式边、29 个事件。乱序寻帧 10000 次与基准一致。20 批计时，去掉 3 批预热。每批 50 次编译，中位 0.404 ms，批均值 P95 为 0.665 ms。每批 5000 次寻帧，中位 0.852 微秒，批均值 P95 为 1.332 微秒。数据只含图编译与事件查找，不含物理、渲染、模型和读取文件。
- 对错误的节点、循环、脚本字段、无效自定义参数和超限图拒绝播放。编辑未接入的孤立节点给警告。高阶图按录制输入预计算，可重复寻帧。尚未提供增量修改已编译时间表的 API。

## 作品原速验收

用 Session 从空工程新建，试改后取消，再提议、采用、撤销、重做、保存与重开。实际运行通过 SDK 编程编辑。没有声称从完整工作台编辑高阶图。Chrome 158.0.8127.37、ANGLE SwiftShader CPU 逐帧缓存。主片 896×504，H.264/AAC，30 fps，0–119 帧，共 4 秒。播放脚本静音，不评价混音。固定机位、演出机位、反面与换位各自完整复播，逐帧日志为 *.frames.json，实际掌心输入为 *.rig.inputs.json。demo.ts 的简化身高挂点仅用于命令行。

| 片段 | 实测和修正 |
|---|---|
| after-fixed、before-play、after-play、after-reverse | F21 离手，F34 碰撞并进入范围。原按键窗口仅 12 帧，F46 超时，错过 F56 的 Q。只把窗口改为 34 帧后，F56 消费三层并召回，F56、60、64 三次涟漪与回程并行，F71 归掌，F75 离开。后续驻留产生的新印记在 F110 消退。 |
| moved-fixed、moved-play、moved-reverse | 对调位置并拉开间距，同一图在 F36 才进入，F56 仍可触发。修复前换位镜头边缘裁切，已放宽同组构图。 |
| double-echo、palette-first、moved-crop | 保留早期诊断片。F62 复拍宿主误把同名回程再当去程画，半速循环 F53–72，确认去程已在 F56 截止。改为同时检查 channel 和 name。背景改深便于辨认金色回程。早期片使用旧挂点，不作最终计时依据。 |
| reopen-play | 使用 sample 下保存的三件套重新打开。事件、120 帧手部坐标和轨迹日志的 SHA-256 分别完全一致。编码文件哈希不同，FFmpeg 对全片计算 SSIM 显示 1.000000（六位精度）。 |

初次忙时浏览器有丢帧，已补充逐帧解码缓存、按作品帧率重放。最终七段 playback.json 每段均 120 帧，浏览器报告零丢帧。原速重放与各帧画面抽查分开完成。未使用 GPU 或 RenderDoc 作深度结论。本次修的是事件路由、颜色和相机构图。

### 制作对照

同一角色和招式，固定镜头分别看素排、主体加反馈、全部叠层、换位落空。flow 与 hold 是内部制作名。下列为本项目审片实验，非任何厂商标准。公共动作模块在复拍期间切换到 enhancedMotion，已按新掌心重录，两种读法的接触较初录各早一帧。

| 视频前缀 | 起势、主拍、余势 |
|---|---|
| flow-fixed / single / stack | 单手向上探，青色、较高音。F15 出手，F28 接触点约 (1.309,1.325,-0.134) 米，F33 主动动作结束，余星独立等待。 |
| hold-fixed / single / stack | 双手收拢后向前送，暖色、较低音。F30 出手，F43 接触点约 (1.299,1.276,-0.112) 米，动作保持至 F62。两版均 F60 按 Q，F75 回掌，收势不锁死二段。 |
| flow-miss-stack / hold-miss-stack | 只移走目标，F33 / F47 落空，目标保持待机，无标记、绽放或回收。 |
| cut-stack | F45 在可打断子树内按 X。只见收束与既有印记，F60 按 Q 没有迟到触发。 |

这里检查施法和反馈时序。固定镜头能看到脚底站姿、上身前移和回摆。未对公共角色做新蒙皮或动捕校准。碰撞为 WASM 技能范围事件。手绘对照另有独立二维页面，未冒充完整三维产品。
