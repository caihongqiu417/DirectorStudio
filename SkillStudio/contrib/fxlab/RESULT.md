# FxLab 实测与接线报告

## 交付范围

[ArtLayers 入口](index.ts) 已实现横扫、地面区域与远程飞行。演出可按蓄力、主体、拖尾、接触、持续分开开关，原版与新版可切换。本线只改 `contrib/fxlab`，未改公共入口、动作、SDK、WASM、项目协议或 npm 依赖。当前工作台源码已经调用 ArtLayers。下述结果分别来自独立试片台和工作台源码，两处都在本地 49232 端口依次运行。未发布桌面版本。

[实测命令与手动入口](README.md) · [16 秒原速六招](C:/Users/26349/Documents/SkillStudioDev/contrib/fxlab/films/overview.mp4) · [可编辑样例](examples/) · [工作台操作记录](C:/Users/26349/Documents/SkillStudioDev/contrib/fxlab/drawn/report.json)

## 实际画、改、取消、保存和重开

Playwright 运行 Chrome，`studio.mjs` 直接从 `app/index.tsx` 内存打包，装载原有角色、舞台与 `public/runtime.wasm`。未连接模型。每例从空工程开始，由鼠标在画笔层发出轨迹，键盘输入原话，点击预览、采用或放弃、保存，重载页面后再经文件选择器打开。检查候选、保存文件和重开工程的深比较。只读 `?graph&review` 暴露的状态，按作品帧调用真实 View 绘制，未向工程注入结果。笔迹识别、道具挂接和击飞由公共工作台与 SDK 完成。

[缩圈前后](C:/Users/26349/Documents/SkillStudioDev/contrib/fxlab/drawn/compare/range.mp4) · [缩短等待前后](C:/Users/26349/Documents/SkillStudioDev/contrib/fxlab/drawn/compare/wait.mp4) · [持物放大前后](C:/Users/26349/Documents/SkillStudioDev/contrib/fxlab/drawn/compare/prop.mp4) · [帧与画面数据](C:/Users/26349/Documents/SkillStudioDev/contrib/fxlab/drawn/compare/report.json)

三个对照视频均为上方修改前，下方修改后，同机位同速，从 F0 到两段中较短的一段结束。完整带效果、素排、背面及演出机位另存于 [drawn](C:/Users/26349/Documents/SkillStudioDev/contrib/fxlab/drawn/)。

### A 让这块地面亮起来

| 操作 | 圆心 X、Z 与半径，米 | 等待 | 首次接触 | 升起对象 |
| --- | --- | --- | --- | --- |
| 俯视画圈并说“蓄力的时候就亮这块，蓄完让里面的人飞一点” | 2.400、0.101，2.585 | 1.50 秒 | F45 | 2、3 |
| 在候选上重画小圈，不输入文字 | 2.404、0.195，1.229 | 1.50 秒 | F45 | 2 |
| 接着说“蓄力太久了” | 2.404、0.195，1.229 | 1.05 秒 | F32 | 2 |

- 画小圈时重新拟合圆心与半径，保留节点 ID 与行为图。第二句文字只改变 `release`，还原这一个字段后整个工程与前一候选相同。采用并重开后再次画大圈，放弃恢复已保存的小圈。
- [F12 蓄力](C:/Users/26349/Documents/SkillStudioDev/contrib/fxlab/drawn/field-short-12.jpg) 提示只覆盖新区域。2 号脚心距圆心 0.891 米，3 号为 2.088 米，3 号身体外缘距圈仍有 0.459 米。F31 尚无接触，F32 已升 0.110 米，[F41](C:/Users/26349/Documents/SkillStudioDev/contrib/fxlab/drawn/field-short-41.jpg) 升 1.099 米，F55 回到地面。3 号全段为 0。背面、演出和关闭特效各次采样结论相同。手上蓄力光不表达地面范围。
- **边界例单列**。[实测工程](examples/field-boundary.skillproject) 的半径 1.042 米，2 号脚心距离 1.253 米，角色半径 0.4 米。脚心在外而身体贴边仍升起。[该例 F12](C:/Users/26349/Documents/SkillStudioDev/contrib/fxlab/paint1/field-short-12.jpg) 可直接核对。当前 `native/skill.cpp` 的 pulse 按区域半径加实体半径判断，`sdk/runtime.ts` 将 zone 作为地面目标送入 WASM。提示几何与区域相符，按脚心严格判定的预期尚未满足。若要改变判定，须由主会话统一内核及提示语义。本线没有扩圆补偿。原话“飞一点”实际峰值接近 1.1 米，幅度是否合意仍需主会话校准。

### B 只让手里这把变大

- 全身机位绕角色画圈并说“我想这么转”，再说“想要速度更快”。由 1 圈/秒改到 1.5 圈/秒，除转速外工程相同。[采用重开](examples/spin-fast.skillproject) 后拖到 F66，在此帧圈住剑尖再画一条加长轮廓。
- [笔迹原画面](C:/Users/26349/Documents/SkillStudioDev/contrib/fxlab/drawn/spin-larger-gesture.jpg) 中先圈选再描长。仅笔迹预览得 1.55 倍，放弃回到 1 倍。重画加上“这把再大点”，同为 1.55 倍。采用、保存和[重开](examples/spin-larger.skillproject) 后保留同一节点和两个部位的笔迹，持物笔迹时间为 2.2 秒。除 `propScale` 和对应笔迹外，整个工程相同，包括转速 1.5 圈/秒、作用半径 5 米、出手 0.4 秒、持续 2 秒与其他对象。
- F0–99 逐帧比对，施法者投影、接触对象序列均未改变。F66 角色胸口至道具挂点的屏幕跨度由 156.67 增至 214.15 CSS 像素，此数值包含手臂和透视。对 1440×481 原始画面逐像素比对，任意通道变化至少 24 的 4,655 个像素仅落在 x 208–380、y 195–248，其他角色所在的右半画面为 0。F5、F80 挂点投影完全一致。
- **时间边界**。转动主段为 F12–72，实际持物投影差异从 F10 延续到 F74。`app/props.ts` 在两端各留约 0.08 秒渐变。若必须仅在旋转内改变尺寸，可将两个渐变端点收进旋转区间。公共文件留给主会话决定。
- 早期 F30 旋转画面里，地纹盖住了大半块地板，抢过手上轮廓。现在仅在旋转场域主体与拖尾给透明度乘 0.48，保留独立的边界与接触重音。画面里持物由角色系统驱动，FxLab 不拉伸持物。视觉判断参照 [F66 原尺寸](C:/Users/26349/Documents/SkillStudioDev/contrib/fxlab/drawn/spin-fast-66.jpg) 和 [F66 加大](C:/Users/26349/Documents/SkillStudioDev/contrib/fxlab/drawn/spin-larger-66.jpg)。主线动作也在并行修改，早期 F30 与最后一版不作单变量对照。

### 不输入文字

额外运行 `node contrib/fxlab/drawing.mjs ink --quick --ink --gpu`。从空白只画[地面圈](C:/Users/26349/Documents/SkillStudioDev/contrib/fxlab/ink/field-ink-12.jpg)或[绕角色的圈](C:/Users/26349/Documents/SkillStudioDev/contrib/fxlab/ink/spin-ink-30.jpg)均可见候选，分别放弃回到空工程。F66 纯笔迹与补文字两次 1.55 倍候选的 JPEG 哈希相同。候选与重开画面解码后最大通道差为 2。重开 1.55 倍工程，再圈同一件持物改到 [2.4 倍预览](C:/Users/26349/Documents/SkillStudioDev/contrib/fxlab/ink/spin-redraw-preview-66.jpg)，没有重复添加持物笔迹，放弃后完整恢复。这是补充帧检查。本线未验上传草图、任意多边形区域、跨多个同类节点的歧义选择或远程模型理解。

## 六招独立试片

[逐帧记录](C:/Users/26349/Documents/SkillStudioDev/contrib/fxlab/release/report.json) · [测量](C:/Users/26349/Documents/SkillStudioDev/contrib/fxlab/release/measure.json) · [回放](C:/Users/26349/Documents/SkillStudioDev/contrib/fxlab/release/playback.json) · [高清单片](C:/Users/26349/Documents/SkillStudioDev/contrib/fxlab/films/)

试片台走 `Session.propose`，空工程预览后放弃，再选主题、关开拖尾、采用、保存、重开，再录。每招各拍固定全身素排、同机原版和新版、演出、反面、叠加脚下地纹、旋转双方位置、换位落空。叠加层仅作用自身。远程落空对准固定地面，防止追踪新位置。全部使用工程 30 fps，F0 起算。影片无音轨。

横扫同用一组身体动作与位置，保留支撑脚、转肩和收手节拍。银青从掌边提前铺开三维水锋，浪纹与缺月渐退。金红先收束再折出绫面，菱纹双边和碎片更快下落。二者不是两份新角色动画。两人没有徒手接触约束，这里量的是区域或飞行命中。目标 7 号，横扫 F24 世界接触点 (1.18, 0.935, 0.09)，地面 F24 为 (1.02, 0.935, 0.88)。飞行在约 1.489 秒接触，首个可见帧 F45，位置 (1.902, 1.313, −0.112)。

把同帧关闭特效的图像作为基准，FFmpeg 解码灰度至少 225 且比基准高至少 45 的像素计入亮部。下表峰值窗口为接触起十帧，余势自接触后第十帧到片尾。单一计数只用来检查重音，不能代表美术质量。

| 表演 | 原版峰值 帧 / 像素 | 新版峰值 帧 / 像素 | 十帧后 | 余势最大 | 叠层余势最大 |
| --- | --- | --- | --- | --- | --- |
| 银青横扫 | 28 / 1825 | 24 / 610 | 39 | 93 | 96 |
| 金红横扫 | 27 / 843 | 24 / 471 | 6 | 10 | 7 |
| 银青场域 | 30 / 2943 | 24 / 385 | 2 | 8 | 11 |
| 金红场域 | 33 / 1058 | 24 / 144 | 0 | 2 | 0 |
| 银青飞行 | 49 / 1575 | 45 / 811 | 56 | 74 | 78 |
| 金红飞行 | 48 / 974 | 45 / 429 | 4 | 4 | 5 |

- 最初横扫 F27 主体过白，飞行 F53 余光抢重音，区域 F44 只剩单调环线。收窄高亮脊、拆开闪光与方向性碎片、分配不同溶解节拍后，银青横扫主体 F19–39、拖尾到 F43、接触层至 F45，金红分别为 F22–35、F40、F39。两者持续状态 F25–61，F72 已清。落空没有给对方触发命中，高亮核心仅在首拍出现。
- 调整前金红场域 F29 仍有 312 个亮像素，F35 仍有 213。银青场域泛光版 F27 纹理被冲淡。场域增益现在在出手后 0.16 秒内从 0.58 降到 0.34，重复接触不重置地纹亮度。复拍结果见表。未见需要逐事件裁定的深度遮挡、拖影或混合异常，未做 RenderDoc 取证。
- 对照方式参考 [David Tart 的审片建议](https://content.animationmentor.com/pdfs/AnimationMentor_TipsTricks_EveryAnimator.pdf#page=45)、[Maya Playblast](https://help.autodesk.com/cloudhelp/2024/ENU/Maya-Animation/files/GUID-1C6EDC8D-DA67-490E-81F1-1205336DEBD9.htm) 与 [Epic Rewind Debugger](https://dev.epicgames.com/documentation/en-us/unreal-engine/animation-rewind-debugger-in-unreal-engine)。缓存每帧，按原速完整播放，结合逐帧数据、定帧与另一机位复核。回放数值来自浏览器播放质量接口，视觉检查取自导出的画面。

## 文件、依赖和运行记录

| 文件 | 用途 |
| --- | --- |
| `index.ts`、`brush.ts`、`shader.ts`、`performance.ts` | 场景接口、复用交错缓冲、GLSL、分阶段几何和计时 |
| `examples.ts`、`examples/*.skillproject` | 双主题三种形态、换位和叠层，实际手绘工程与边界复现 |
| `server.mjs`、`preview.html`、`preview.ts`、`review.mjs`、`measure.mjs` | 独立比较器、逐帧录制与亮部测量 |
| `studio.mjs`、`drawing.mjs`、`compare.mjs` | 工作台源码内存服务、真实输入与存取、上下对照影片和像素核查 |
| `fxlab.test.ts`、`tsconfig.json`、`README.md`、`RESULT.md` | 独立测试、类型检查、命令与结果 |

- 入口为 `new ArtLayers(scene)`、`update([{skill,time,center,yaw,hand,frame,aim}])`、`update([])` 和 `dispose()`。单位米、弧度、秒。新增可选 `direction` 与 `includeRange`。每次释放最多五个动态网格。传空数组隐藏并保留缓存，销毁时释放几何和材质。无需在运行帧修改工程。
- [完整命令](README.md#检查) 使用现有 Node 24.13、Three.js 0.183.2、TypeScript 5.9.3、tsx 4.21、Zod 4.3.6、esbuild 0.27.4、playwright-core 1.58.2、Chrome、FFmpeg 9.0.1、ffprobe。源码工作台另依赖项目内 React 等已有包。类型检查成功，独立测试 9/9 通过，包括 32 个同时飞行物、双层、倒拖、释放资源、免疫、落空、重复命名、候选回滚、分层开关、圈选中心和贴边例。
- 独立 SwiftShader 逐帧生成 768×432 的 48 段 3,882 帧，以及带泛光 1280×720 的 6 段 480 帧。工作台 1440×481 画布补齐到偶数高度，Chrome 请求 D3D11，逐帧让出时间并采样 GPU 使用率，11 段 1,156 帧。另从缓存剪出 3 段对照 323 帧。最终四组浏览器 1 倍速播放均记录为 0 丢帧。未测移动设备实时帧率。
- 初版回放有一段解码丢 1 帧。一次连续测试因第二例继承了自动保存的工程而中止，改为明确点「新建空工程」并断言起始状态。CPU 满载时停止本线一次慢速绘制试跑，改在显卡低负载时限速缓存完整重录。最终结果以 release、films、drawn、ink 为准。

## 参考与资源

- 阅读 [Riot 视觉特效课程](https://www.riotgames.com/en/artedu/visual-effects) 和 [游戏信息可读性说明](https://www.leagueoflegends.com/en-us/news/dev/clarity-in-league/)，据此分别检查范围信息、主拍和叠层噪声。[人物案例](https://www.leagueoflegends.com/en-us/news/dev/champion-insights-lillia/)、[动画课程](https://www.riotgames.com/en/artedu/character-animation) 与 [美术总监访谈](https://www.uisdc.com/king-glory-art-interview) 用于对照造型、起势、间距与收尾。样例保留风声和脉冲的工程选项，影片未验音画同步。
- 阅读 [Ashima Arts 的 noise2D.glsl 源码](https://github.com/ashima/webgl-noise/blob/master/src/noise2D.glsl) 中的单纯形变换、置换与角点衰减。借鉴无贴图噪声做法，实际使用自写四角插值、纤维流向和阈值溶解，未复制其 MIT 源码。笔触、图纹、参数和 shader 为本项目原创，未下载外部角色、纹理或模型。
- 实际复用工程内 `app/view.ts`、`app/props.ts`、`app/range.ts`、现有舞台、动作和 Quaternius CC0 角色 astral、ember、ranger。授权与打包记录见 [工程角色清单](../../public/actors/heroes-sources.json) 和 [角色来源](../../public/actors/README.md)。本线没有修改或重新分发 GLB。

## 公共接线建议

`app/view.ts` 当前对近身和带持物技能使用 ArtLayers，`?classicFx` 回到原版。空手远程在工作台仍走旧路径，六招对照里的空手远程由独立台驱动。工作台已有 Windup，保留 `includeRange` 默认关闭可避免重复。地面提示与实际地纹都读取当前候选 zone。现有点选路径只搜索旧 Effects 与 chainFx。若主线扩展到直接点选新版特效，可按 `art.pickables` 的 `userData.skillId / time / part` 选中阶段，charge 映射 action。射线需再过滤遮罩透明区和相机朝向闪光。当前已经验证的是在工作台上画圈对准对象再改，未验证全部特效都能按可见像素直接点击。
