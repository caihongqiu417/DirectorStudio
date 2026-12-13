# 造境 · 含糊指令、指代和追改

本线交接于 2026-12-13，路径以 MapStudio 为根。只新增了 sdk/conversation、app/conversation、tests/conversation。公共入口、工作台原实现和宿主都没有改。主线程可以先运行独立验证页。

## 看效果

实测根目录为 [Conversation-20261212-A](C:/Users/26349/Documents/ZaojingReview/Conversation-20261212-A)。独立页挂载了真实 Workspace、Viewport 和本线的 React 组件，复用已安装的依赖和本机静态资源。录制页的 Provider 会在遇到需要推理的指令时报错。文字模型试验另跑在 Node 中。

- [原速操作片](C:/Users/26349/Documents/ZaojingReview/Conversation-20261212-A/ui/take-wsSQiK/review-final.mp4) 以采集时钟编码，1440 × 864，H.264，25 帧/秒，1892 帧，75.68 秒。[原始操作与时间戳](C:/Users/26349/Documents/ZaojingReview/Conversation-20261212-A/ui/take-wsSQiK/run.json) 包含 263 个浏览器更新帧和 75.687536 秒实测时长。Chrome 158.0.8127.37、ANGLE SwiftShader CPU，录制时暂停风的持续刷新，操作和等待时间保留。编码帧率不代表视口帧率。无页面或控制台错误。
- [空白](C:/Users/26349/Documents/ZaojingReview/Conversation-20261212-A/ui/take-wsSQiK/01-empty.png) → [左绕](C:/Users/26349/Documents/ZaojingReview/Conversation-20261212-A/ui/take-wsSQiK/02-left.png) → [右绕](C:/Users/26349/Documents/ZaojingReview/Conversation-20261212-A/ui/take-wsSQiK/03-right.png) → [回第一版加弯](C:/Users/26349/Documents/ZaojingReview/Conversation-20261212-A/ui/take-wsSQiK/05-revised.png) → [重开后补景](C:/Users/26349/Documents/ZaojingReview/Conversation-20261212-A/ui/take-wsSQiK/07-planting.png) → [背面](C:/Users/26349/Documents/ZaojingReview/Conversation-20261212-A/ui/take-wsSQiK/10-reverse.png) → [澄清后点选](C:/Users/26349/Documents/ZaojingReview/Conversation-20261212-A/ui/take-wsSQiK/11-selected.png) → [半米位移预览](C:/Users/26349/Documents/ZaojingReview/Conversation-20261212-A/ui/take-wsSQiK/12-local.png)。
- [第一笔确认的路](C:/Users/26349/Documents/ZaojingReview/Conversation-20261212-A/ui/take-wsSQiK/road.zaojing) 在约 27 秒重开，确认打开后再导出，world 一致。约 35 秒确认四株植物，45 秒放弃天气，约 50 秒重新预览并确认。约 57 秒提出一次澄清，点选后预览右移半米，约 72 秒放弃。[最终工程](C:/Users/26349/Documents/ZaojingReview/Conversation-20261212-A/ui/take-wsSQiK/editable.zaojing) 只保存一条步道、四个独立植株和已确认的天空。重新读包、试移并放弃，路两端双向可达，原物件保持。可以从独立页的“打开工程”继续编辑。
- 首录 take-Or9Fze 在远景里难看清矮植分布。改为按净空间和目录标称高度选植物，足够宽时第一版增加高低层次，保留低矮方案。用同机位复拍 take-wsSQiK。复核发现 Chrome 压缩帧有乱序，已按采集时间排序并限制末尾停帧。交付用 review-final.mp4。review.mp4、review-timed.mp4 是这一目录里的早期编码，保留供排查。

## 依据和职责

- [Andreas 等，Task-Oriented Dialogue as Dataflow Synthesis](https://aclanthology.org/2020.tacl-1.36/) 与 [微软公开代码](https://github.com/microsoft/task_oriented_dialogue_as_dataflow_synthesis) 将指代和修订建模为对前文片段的复用。本线只保留可追溯的一轮候选、焦点和待回答的操作，单独处理回选、更正和追加。没有训练或复制其模型。
- [Holodeck 2.0](https://arxiv.org/abs/2508.05899) 将物体识别和空间约束分开。本线由已有 observe、suggest、interpret 处理引用与开放描述，真实位置和能否采用交给 Session 和编译后的空间数据。
- [Riot 的地图改动复盘](https://www.leagueoflegends.com/en-au/news/dev/dev-season-2024-map-changes/) 从路线、接近方式和空间影响解释改动。这里落实为镜头反向复测、保留原先可通行的入口和路口。没有引入特定游戏规则。

[language.ts](./language.ts) 处理中文数词、指代、否定、改口和镜头方向。[spatial.ts](./spatial.ts) 按地图边长、笔迹、视线和目录实际尺寸确定可调整的试摆，默认移动 1 米、步道宽 2.4 米。空白时左右绕行保持同一起终点，已有路线加弯保留本地变换与控制点，在最长段增加偏移为该段 18% 的控制点。[guard.ts](./guard.ts) 比较操作、确认数据、预览数据和实际展开实例，拦截多改、错删、锁定、移出选区与间接联动。[checks.ts](./checks.ts) 对比修改前后的占地、地图边界、入口、道路中心线和原路口的双向可达性。无路用 5 × 5 格网抽查两端。walks 是通过的有向通行抽查数。比较只返回通过检查的候选，并记录排除原因。

## SDK 接口

[入口](./index.ts) 和 [类型](./types.ts) 不依赖 React、浏览器、Three 或宿主。沿用 zaojing/world@1，右手系、米、Y 向上、地面 X/Z、角度为度。view 是 SDK View，左右取相机水平右向，后景取视线在地面的前向投影。无镜头或垂直俯视按上北下南。selection.hit 与地面笔迹用米，可见面笔迹只认 surface.ids 和当前选择的交集。图板在解释器里按已有标定换算。

从 MapStudio/tests/conversation 下导入的完整调用形式如下。实际调用可见 [study.ts](../../tests/conversation/study.ts)、[turn.test.ts](../../tests/conversation/turn.test.ts) 和 [嵌入组件](../../app/conversation/index.tsx)。

```ts
import { Session, blank, type Provider } from '../../sdk/index.js'
import { proposeTurn, type TurnInput } from '../../sdk/conversation/index.js'

const session = new Session(blank())
const input: TurnInput = {
  world: session.world,
  view: {eye:[0,9,22], target:[0,0,0], aspect:1.6, fov:55},
  selection: {ids:[]}, refs:[], request:'来条小路'
}
async function review(provider:Provider, signal:AbortSignal) {
  const rev = session.revision
  const turn = await proposeTurn(input, provider, signal)
  signal.throwIfAborted()
  if (turn.kind !== 'candidates') return turn
  const choice = turn.candidates[0]
  const p = session.propose(choice.ops, choice.summary, rev)
  return {turn, original:session.world, preview:p.world,
    approveOnClick:()=>session.approve(p.id),
    discardOnClick:()=>session.discard(p.id),
    revise:(request:string)=>proposeTurn({...input,request,
      previous:{turn,index:0,status:'preview'}},provider,signal)}
}
```

- world 永远传 session.world。previous.index 从 0 开始，传本模块上一次返回的原对象。preview 可选回另一种未确认草案，结果的 ops 已含前序改动，直接作用于确认版。切换前对自己持有的旧预览执行 discard，再 propose 新候选。不要把两个 ops 数组再次拼接。approved 要与实际确认的 world 一致，discarded 不恢复焦点，question 配合选择或短答补充。kind 为 discard 只表达放弃意图，调用方负责核对预览 ID 后撤回。没有隐式 approve。仅保存 session.world。
- kind 为 candidates 时读 candidates[].summary、ops、checks、model。kind 为 question 时只展示 question 和首条歧义原因，answer 为 selection 表示可以用点选回答。各分支独立携带 intent、missing、assumptions、ambiguities、preserve.ids、preserve.rules、evidence。ID 列出明确保护项，范围外保护另以规则说明。临时上下文用 WeakMap 按返回对象关联，刷新或跨进程序列化后须重新预览。取消与服务传输失败向调用方抛出，不生成虚构替代方案。
- 例如已有工程可传 selection 为 `{ids:['n_jqe3ut']}`，圈画为 `{ids:[],stroke:{tool:'loop',radius:1,points:[[2,2],[9,2],[9,8],[2,8]]}}`。refs 接受当前勾选的 Reference[]，可传 `{board:{id:'ref',name:'墙面',role:'style',angle:''},image:'',observation:'金属饰面'}` 或本机图片数据 URL。图像未观察时按序 observe，再调用 suggest。planBoard 必须对应工程中已标定或可使用默认比例的 plan 图板。调用方负责选择受信任的本机 Provider。

## 主线程接线

本线没有编辑共享入口。源码可直接导入。若要在 SDK 包根公开接口，主线程可在 sdk/index.ts 追加 `export {proposeTurn,type TurnInput,type TurnResult,type Candidate,type Reading} from './conversation/index.js'`。若有同名类型可改用别名。保持现有 Provider 签名，app/workspace.ts 当前 provider 常量为文件私有，主线程可给原常量加 export 并在 app/index.tsx 复用。

```tsx
import { ConversationDock } from './conversation/index.js'
import { provider } from './workspace.js'
import { Dock } from './workbench.js'

<ConversationDock w={w} provider={provider} fallback={<Dock w={w}/>}/>
```

建议放在当前输入区的容器内，按模式和原 Dock 互斥并保持挂载，净画面可用 hidden 隐藏。原 Dock 仍处理其他工具的预览。传入 references 可复用已观察的图，组件只读取 w.refs 里勾选的来源。组件经 w.stage、w.compareVersion、w.decide 进入现有提案与持久化流程，界面不直接写 World。独立验证页在 [demo.tsx](../../tests/conversation/demo.tsx) 传入显式离线 Provider。未改公共 CSS、快捷键、构建脚本或 npm 脚本。

## 实测与口径

[24 组自建输入](../../tests/conversation/cases.ts) 共 48 轮。每组两轮，选区、镜头、笔迹、已确认基线相同，按确认版内容哈希配对，无排除轮。空场、手排后重新读入的工程、重复名字、错字、单字段、反打、圈画、可见面、纠正、取消和锁定均在内。未读取盲测保留集。

[固定结构化提案对照](C:/Users/26349/Documents/ZaojingReview/Conversation-20261212-A/study/pairs-4/summary.json) 将每轮预先公开的同一个动作输入提供给两边的 Provider。旧流程对非空编辑请求调用 suggest，新流程可直接解释确定关系，其余走 suggest。测试意在比较上下文和范围处理，不能估计未知自然语言的模型准确率。旧流程的空输入不提交，放弃可点按钮但不解析文字，均按实际边界单列。首跑“分散”漏识别，补齐空间关系词形后重测。

| 指标 | 旧流程 | 多轮 |
| --- | ---: | ---: |
| 应出预览的轮次中可预览 | 37/42，88.1% | 42/42，100% |
| 已给预览中存在额外改动的轮次 | 3/40 | 0/42 |
| 已给预览中保留原物件 | 38/43 | 43/43 |
| 漏改轮次，含缺少必要的第二种空间关系 | 6 | 0 |
| 澄清次数，期待 5 次 | 0 | 5 |
| 识别文字放弃，期待 1 次 | 0 | 1 |
| 全部条件正确 | 36/48 | 48/48 |
| 中位耗时 / P90，毫秒 | 2.961 / 5.093 | 17.122 / 29.513 |

耗时包括生成、事务和编译，排除写盘、评分和真实模型推理。新流程增加几何与通行检查，受控时间更长。误改和保留项按首选预览计，另要求所有候选通过判定。旧流程给出的 40 次预览里有 3 次应当先澄清。每轮原始输入、候选与确认结果在同级 records。

[本机实际对照](C:/Users/26349/Documents/ZaojingReview/Conversation-20261212-A/study/local-pairs-2/summary.json) 仅第 6、8 组，共 4 轮。[旧记录](C:/Users/26349/Documents/ZaojingReview/Conversation-20261212-A/study/local-control-1/records) 和 [新记录](C:/Users/26349/Documents/ZaojingReview/Conversation-20261212-A/study/local-pairs-2/records) 使用本机 llama.cpp、Qwen2.5-Coder-7B-Instruct、种子 35，串行热调用。双方可预览 4/4，误改 2→0，漏改 1→0，保留 5/6→6/6，澄清均 0。旧版把“别变暗”的曝光设为 −2，追改瓷瓶时误动长椅。新版保持时刻、日光、曝光和云量，瓷瓶最终为 [1,0,-2] 米。旧版 4 次模型调用总墙钟 86.559 秒，新版仅风力请求调用模型，另三轮本地解释，总墙钟 10.902 秒。旧版有一次等待约 59.8 秒，服务报告作答约 10.4 秒。共享机器排队、进程核验和调用次数差异使这组数据不宜用于宣称加速倍率。

实测之后共享 planner.ts 新增一行关于未指定端点的道路提示。verify.ts 校验出只有这一行造成新流程请求哈希不同，复用历史答复后四个候选 world 都与当时相同。此项仅复查兼容性，未将重放计作新推理。

## 复现

在 MapStudio 目录用 PowerShell 执行。新报告使用新目录，不覆盖现有记录。

```powershell
$root = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'ZaojingReview\Conversation-20261212-A'
$env:TSX_DISABLE_CACHE = '1'
$env:TEMP = Join-Path $root 'tmp'
$env:TMP = $env:TEMP
[System.IO.Directory]::CreateDirectory($env:TEMP) | Out-Null
node --import tsx --test tests/conversation/*.test.ts
node node_modules/typescript/bin/tsc --noEmit --module ESNext --moduleResolution Bundler --target ES2022 --strict --skipLibCheck --types node --lib ES2023 --resolveJsonModule sdk/conversation/index.ts
node node_modules/typescript/bin/tsc --noEmit --module ESNext --moduleResolution Bundler --target ES2022 --strict --skipLibCheck --jsx react-jsx --types node,react,react-dom --lib ES2023,DOM,DOM.Iterable --resolveJsonModule ((Get-ChildItem -Path tests/conversation -File -Include *.ts,*.tsx -Recurse).FullName)
$env:CONVERSATION_STUDY = Join-Path $root ('study\paired-' + [guid]::NewGuid())
node --import tsx tests/conversation/study.ts
node --import tsx tests/conversation/verify.ts $root take-wsSQiK pairs-4 local-pairs-2
node tests/conversation/record.mjs
```

专项测试 25/25 通过，SDK 在不含 DOM 的类型环境下通过，React 与测试入口严格类型检查通过。verify 会使用 ffprobe 并重新打开本次交付归档。录制需要本机 Chrome 或 Edge、FFmpeg、已有 playwright-core 和 esbuild。新录制直接输出定时修正后的 review.mp4。只想交互时运行 `node tests/conversation/record.mjs --serve`，打开打印出的随机回环端口，按 Ctrl+C 结束自己的验证页。此页没有聊天记录和独立工程格式。

若共享服务已有空闲、已预热的文字 7B 并确认没有显卡争用，可在新终端沿用上面的 root 和缓存设置，设置 `$env:CONVERSATION_GROUPS='6,8'`，指定全新的 CONVERSATION_STUDY，再运行 `node --import tsx tests/conversation/study.ts --local`。该脚本只允许 127.0.0.1:47960，核对本机模型进程。默认实验无网络请求。不要在视觉 worker 工作时主动切换。

## 仍有限制

- 常见中文短语和空间修订采用有限语义规则，开放内容依赖注入的 Provider。没有覆盖任意多意图长句、跨会话回忆、未知方言或所有错别字。保留规则遇到冲突会保守地请求澄清。非目标类澄清通常需要重说具体要求。
- 后景取镜头地面投影与有限邻域，未做像素遮挡推断。几何检查用 SDK 碰撞代理，不能保证渲染网格、树冠或衣料表面不相交。通行抽查不能代替完整玩法验收。地形变动后的边界可达性仅报告。保亮只约束光照参数，冷色和雾仍会改变感知亮度。
- 真实视口录制走独立挂载页，未接公共主界面，未测 GPU 帧率。切换草案先放弃上一预览再重新 stage，在软件渲染中会短暂显示原版。引用图链路用受控观察答复验证，未调用真实视觉模型。没有跑 Unity、宿主、全仓构建或盲测。
