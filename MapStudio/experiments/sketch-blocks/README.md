# 造境 · 草图搭建

## 屋顶版 · 从这里开始

[双击启动](start.cmd) · [同机位补顶前后](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/run-1797138569226/before-after.jpg) · [59 秒实录](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/run-1797138569226/walk.mp4) · [高清过程](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/run-1797138569226/process.jpg) · [多坡顶工程](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/run-1797138569226/repaired.zaojing) · [双坡顶工程](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/run-1797138569226/gable.zaojing) · [平屋顶工程](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/run-1797138569226/flat.zaojing)

画闭合外墙，优先给出「坡顶房 · 留门」。点选旧工程的闭合墙体或屋面也能改顶。右侧可选多坡、双坡、平顶或无顶，坡度 8° 到 45°，出檐从外墙皮向外量 0 到 1.2 米，分青灰和陶红。新坡顶默认青灰、29°、出檐 0.38 米。点「掀顶查看」临时检查室内，点「盖回屋顶」恢复显示。只有确认「无顶」才会移除屋顶。续画时自动掀顶露出墙角。改层高或改轮廓后同一提案会更新屋面。走动时可用上下键或上下拖动检查顶板。标准 building 用自身屋面枚举，不提供独立出檐和坡度。

若本机 48235 已有服务，双击启动与录制脚本会用独立 Chrome 页在内存里直接读取新版三个资源，保留已有服务及旧窗口。直接刷新旧服务地址可能还是旧版。此次实测走了这个独立窗口分支。

### 屋顶接入和保存

保留下面的 Desk 入口。新候选上的 roof 字段通过 desk.stage 与装配一起提交。直接只提交 value 会遗漏额外的屋顶。给已确认的旧墙加顶时，可在宿主选中一件墙板或屋面后调用以下函数。

```ts
import {cover, findPart, type Desk} from '../experiments/sketch-blocks/blocks.js'
import {standard} from '../experiments/sketch-blocks/roof.js'

function previewRoof(desk: Desk, partId: string) {
  const r = findPart(desk.preview, partId)
  if (!r || !('sketch' in r)) throw Error('请点选闭合装配墙')
  return desk.stage(cover(r, {...standard, pitch:31, eave:.52, surface:'terracotta'}))
}
```

比较 desk.original.site 与 desk.preview.site。采用用 desk.session.approve(提案.id)，取消用 discard。只保存 desk.book.save() 交出的 world 和 manifest。顶板、山墙、坡面、檐边、女儿墙、脊线和压条均保存为标准 shape 节点。顶板 note 存 sketch-roof@1/ 参数，子件关联原配方 ID。RoofBook.save 补齐 assemblies.json 的 loose 上方实体记录，公共 AssemblyBook 和 compileAssembly 可以直接重读。手改生成件前需注意，后续重建同一屋顶会重新计算这些子件。被锁定的改动会被拒绝。

[pitches.ts](pitches.ts) 对凹多边形分三角，裁剪分坡平面，再消掉共面内边。多坡使用有限檐边的分段线性距离，凹角采用邻坡相交，双坡沿最长檐边布置屋脊。[roof.ts](roof.ts) 把面投回有厚度的局部棱柱。参考 [CGAL 多边形偏移与直骨架](https://doc.cgal.org/5.6.2/Straight_skeleton_2/index.html)、[Houdini Poly Expand 2D](https://www.sidefx.com/docs/houdini/nodes/sop/polyexpand2d) 和 [开源直骨架实现](https://github.com/StrandedKitty/straight-skeleton)。本实验采用独立的平面裁剪算法，没加入第三方依赖。对极端凹轮廓不保证与精确直骨架一致。屋顶仅支持一个闭环、最多 96 段，窄缝处出檐相交会拒绝。当前只做到可编辑白模，不含瓦片细模、开天窗和带内院孔洞的屋面。

### 屋顶实测

- [记录](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/run-1797138569226/report.json) · [全片抽帧](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/run-1797138569226/contact.jpg)。Chrome SwiftShader 实录 59.31 秒，551 次画面更新，编码为 24 帧/秒的 59.33 秒视频。上一版 grown.zaojing 在同机位补了 31°、出檐 0.52 米的陶红多坡顶。原有 45 个节点逐项一致。九边轮廓的背面初版出现额外折脊，修正凹角接坡后从 14 块减至 9 块。改双坡再改平顶，连续撤销两次后与加顶副本一致。
- [覆盖检查](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/run-1797138569226/roof-check.json)。矩形、L 形、U 形、斜边轮廓，各测原位及镜像、缩放、旋转、换位后的构图，三种顶合计 24 组。仅向屋面三角形发射竖直射线，26,319 个轮廓内样本均命中，6,642 个避开出檐带的外部样本均未命中。另读六份浏览器保存副本并重新改高复测。离散采样不保证每个接缝都完全密合。
- [门口射线与双向通行](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/run-1797138569226/doors.json)。八次检查均通过，旧工程换三种顶后仍是净宽 2 米、净高 2.3 米，两向重放偏差为零。独立严格 TS 检查、旧版 verify.ts 回归与 start.cmd --smoke 通过。

## 初版草图与原始对照

独立实验，使用已有 SDK、装配、文件读写和渲染器。只监听本机 48235。没有接入公共工作台，也没有启动或请求任何模型。全程用 CPU 与 Chrome SwiftShader，实验源码只放在这里，运行输出另放专属 C 盘目录。

[12 格高清实录过程图](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/run-1797126316445/process.jpg) · [78 秒原速视频](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/run-1797126316445/walk.mp4) · [续画后的工程](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/run-1797126316445/grown.zaojing) · [已有道路旁搭建](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/run-1797126316445/beside.zaojing) · [双组装配只改一组](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/run-1797126316445/extended-pair.zaojing)

## 运行

双击 [start.cmd](start.cmd) 可直接启动。它会在专用浏览器资料目录里打开软件渲染窗口，关闭工作台标签后退出本次入口。点「保存副本」会把带时间戳的工程写到 [downloads](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/downloads/)，路径同时显示在本次启动窗口。已用同一启动代码的 --smoke 模式核验加载、下载和退出。

如需手动运行服务，在项目的 PowerShell 里执行。使用既有 Node 24、node_modules、Chrome，录制另需 FFmpeg。esbuild 只在内存打包。

```powershell
Set-Location -LiteralPath D:\Cdev\DirectorStudio\MapStudio
$base = 'C:\Users\26349\Documents\ZaojingReview\SketchBlocks-1213'
$env:TEMP = $env:TMP = Join-Path $base 'tmp'
$env:MAP_DIST = Join-Path $base 'dist'
New-Item -ItemType Directory -Force -Path $env:TEMP | Out-Null
node experiments/sketch-blocks/serve.mjs
```

访问 [草图搭建](http://127.0.0.1:48235/)。若要指定软件渲染，可在另一个 PowerShell 里启动隔离配置的 Chrome。

```powershell
$base = 'C:\Users\26349\Documents\ZaojingReview\SketchBlocks-1213'
$env:TEMP = $env:TMP = Join-Path $base 'tmp'
& 'C:\Program Files\Google\Chrome\Application\chrome.exe' "--user-data-dir=$base\browser" --disable-gpu --use-angle=swiftshader --enable-unsafe-swiftshader --no-first-run http://127.0.0.1:48235/
```

1. 按住左键画折线，松手即出预览。断笔可以反向补上。用「退一笔」修正。每次先完成一个相连轮廓。
2. 点不同搭法切换同机位预览。斜看或右键转到正面，选墙后沿墙面横划门宽。已有门所在的边会改宽、移门。开另一道门要划在另一条边上。
3. 点「拖高度」上下拖动所选白模，虚线指示新高，松手检查实际几何。也可拖动右边每层高度条。点「看原版」再回到预览，只有「确认采用」才写入。撤销和重做同样先预览。
4. 「试走」回放门前后的短路线。「走一走」后点地面，WASD 移动，左右方向键或拖鼠标转向，Esc 返回。请在俯视下选择起步点，避免选中墙后地面。
5. 保存为 .zaojing 副本。打开需要确认，切换工程会离开未保存的当前编辑。点选已保存的墙，选「接着画」。敞开的墙可从任一绿点继续，闭合墙从一个绿点画到相邻绿点，替换这一条无门边。保留原组编号和已有的门。

## 主线最小接法

从 MapStudio/app 调用。右手系，Y 向上，水平 [X,Z]，长度为米，偏航角为度。输入可以来自任何机位，先用实际相机投向地面。pixelM 是笔迹附近每个 CSS 像素对应的米数，取水平、竖直两方向每像素长度的几何平均后沿笔迹取中位数。纯 SDK 调用不依赖 WebGL 或浏览器。

```ts
import {blank} from '../sdk/index.js'
import {Desk,suggest,checkDoors,findPart,cut,resize,extend} from '../experiments/sketch-blocks/blocks.js'

const desk = new Desk(blank('草图'))
const result = suggest(desk.original.site, [
  [[-6, 3], [5, 3], [5, -2]],
  [[-6, 2.9], [-6, -1], [0, -4], [4.9, -2]]
], 0.025)
const draft = result.options[0]                 // UI 列出 options，也可切到其他候选
const proposal = desk.stage(draft)              // 只预览
const original = desk.original.site
const candidate = desk.preview.site
const checks = checkDoors(desk.preview, draft.id)
const accept = () => desk.session.approve(proposal.id)
const cancel = () => desk.session.discard(proposal.id)
```

- 宿主只持有一个编辑头。这里由 Desk.book.session 管理。每次 stage 或 undo / redo 后重取待审 ID，不能沿用上一帧按钮的 ID。已存在的宿主若要保留原历史，需让同一个 AssemblyBook 从初始化起持有 Session，或提取本目录的候选函数接已有 book.stage，勿让两个 Session 同时写。只用 suggest 时，纯 shape 装配的 value 是 AssemblyResult，独立建筑是 Op[]。主线若只提交 value.ops 会丢配方。
- 选中 `findPart(desk.preview, 子件ID)`。有 sketch 的对象是配方。把 `cut(site, 配方, 起点XZ, 终点XZ, 命中子件ID)`、`resize(site, 对象或配方, 层高)` 或 `extend(site, 配方, 笔迹XZ数组, pixelM)` 的返回值交给 desk.stage。site 取 desk.preview.site。重画已有草稿会从确认头重新计算一次完整改动。
- [main.ts](main.ts) 展示了打开、比较、确认、另存及历史操作。用 openProject 得到 world、media、extensions，从 assemblies.json 解码 manifest 后调用 new Desk(world, manifest)。只在确认后调用 book.save()，将 manifest 写回 extensions 的副本，与未改的附件一起交给 saveProject。独立 world.json 不能保留装配配方。其他扩展按字节传递，不会重算外部模块的派生数据。
- [ink.ts](ink.ts) 处理断线、噪声、简化和闭合。[blocks.ts](blocks.ts) 生成候选，处理选边、稳定顶点键、装配、导航和事务。[view.ts](view.ts) 复用 primitive、building、ribbon，执行地面射线及可见墙面平面反投影。颜色只用于白模辨识，原始材质字段仍留在作品里。

## 验证与复现

复用上面的环境变量。录制会在专属目录新建 run-时间戳 子目录，只读同级 pattern-ui03/road.zaojing、Assembly-1212-7da1/run-1797089816035/pair.zaojing 和本实验初版 run-1797126316445/grown.zaojing。完整的补顶对照、过程图和八次门洞复测需要这三份文件。本次均已执行。

```powershell
node node_modules/typescript/bin/tsc --strict --lib es2023,dom,dom.iterable --noEmit --target es2022 --module esnext --moduleResolution bundler --skipLibCheck --types node --resolveJsonModule (Get-ChildItem experiments/sketch-blocks/*.ts).FullName
node --import tsx experiments/sketch-blocks/verify.ts "$base/../pattern-ui03/garden.zaojing" "$base/../pattern-ui03/road.zaojing" "$base/../workshop/grove.zaojing"
node --import tsx experiments/sketch-blocks/stress.ts
node experiments/sketch-blocks/play.mjs
$run = (Get-ChildItem $base -Directory -Filter 'run-*' | Sort-Object Name -Descending | Select-Object -First 1).FullName
node --import tsx experiments/sketch-blocks/measure.ts $run
node --import tsx experiments/sketch-blocks/roof-check.ts $run
node experiments/sketch-blocks/sheet.mjs $run
```

### 2026-12-13 实测

- [录制日志](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/run-1797126316445/report.json) · [视频参数](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/run-1797126316445/video.json) · [全段抽帧](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/run-1797126316445/contact.jpg) · [穿门抽帧](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/run-1797126316445/gate.jpg)。Playwright 操作真实 Chrome 159.0.8154.58，ANGLE SwiftShader，1440 × 900，控制台错误 0。CDP 捕获 321 张更新画面，按各帧时间戳保留停顿，78.10 秒操作，成片 78.08 秒。视频封装为 24 帧/秒，静止画面重复，不能据此推算实时渲染帧率。橙点跟随真实指针事件。
- 空白工程两笔反向拼接，首尾差 0.38 米。7 角墙体斜视开门，直接拖高再用滑条微调到 4.4 米，重开接为 9 角。撤销与重做后的 world 和 manifest 分别与两版保存结果一致。已有道路逐节点未变，斜视画入五角轮廓，最大角点偏差 0.0953 米以内。已有双组装配只续第一组，3 点变 5 点，另一组配方及全部子件逐项相同。garden、grove 另做了只读解包和装配编译。
- [实物门洞测量](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/run-1797126316445/doors.json) 从四份保存副本重建可见三角面，测五道门，含同一门续画前后的两次。门宽分别为 2、2、1.6、1.6、1.6 米，高 2.3、2.3、2.3、2.2、2.2 米。各门两侧一米射线均无阻挡。按半径 0.28 米、身高 1.75 米、最大台阶 0.48 米，8 厘米以内采样间隔构建双向局部导航，再用 walk 重放，两向最大误差均为 0。另用按键从门外实际穿入。此项只测门附近通行。
- [专项检查](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/check.log) 3 个非规则轮廓各跑 4 种组合，含反画、镜像、旋转、换位、0.6 和 1.75 倍尺度。12 组原角点到拟合边的最大偏差约 1.34 厘米，均完成双向过门。另测了断笔、1.4 米开口歧义、自交、过远断线、过窄门、过高角色、挡板、锁定和过期预览。独立严格 TypeScript 检查通过，未运行主线全量测试。

### 抖动对照

[首版结果](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/stress-before.jsonl) · [最终结果](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/stress.jsonl)。同一凹六边形，每档 24 个随机种子，随机缩放转向、镜像、2/3/6 笔拆分、笔序反向与末端短缺。测试在世界坐标加入每轴均匀随机误差，基准每像素 0.028 米，随图形等比缩放。这是合成压力测试。严格通过要求能生成带门候选、正好保留六角，且双向顶点到轮廓边的最大距离除以倍率后不超过 0.22 米。

| 每轴最大抖动 | 首版严格通过 | 最终严格通过 | 最终能出带门候选 |
|---|---:|---:|---:|
| 1 像素 | 22 | 22 | 24 |
| 2.5 像素 | 17 | 22 | 24 |
| 4 像素 | 1 | 22 | 24 |
| 6 像素 | 0 | 17 | 24 |

首版按固定像素容差简化，抖动大时生成许多假角。现取局部横向偏差中位数估计抖动，限制在轮廓对角线的 2.6% 内，按段内采样做正交直线拟合，交点偏离过多则保留原点。断笔按最近端点合并，拼接上限 1.2 米，与噪声放宽分开计算。超出自动闭合阈值但在对角线 22% 且 3 米内的近闭合轮廓，可比较补口与敞开方案。两种失败仍可出现，即近邻错接和小折角被抹平。强抖动样本中仍有 7 组多角或偏差过大。

## 依据与边界

交互参考 [Igarashi 与 Hughes 的多候选草图界面](https://cs.brown.edu/people/jhughes/papers/Igarashi-ASI-2001/paper.pdf)、[Epic Draw Polygon 交互拉伸](https://dev.epicgames.com/documentation/unreal-engine/API/Plugins/MeshModelingTools/EDrawPolygonExtrudeMode) 和 [Simplify.js](https://github.com/mourner/simplify-js)。采用的简化器是项目 sdk/geometry.ts 中的 RDP。候选用原轮廓装配墙、实体或回廊。只有面积占旋转包围盒至少 91%、面宽和进深至少 3 米、层高适配的轮廓会额外尝试整栋 building。会改变轮廓的方案需手动选择。

- 最多 32 笔、8192 个输入点，简化后最多 128 个角。一次处理一条连通链，不支持画中庭内孔、分叉路网或自动拆多栋。多端点密集时采用贪心拼接，形状特别尖或太挤会被装配器拒绝。单张未知相机照片不能直接反推三维。斜视使用本视口真实相机与地面或墙面，掠射角需换位。
- 任意划门只适用于可编辑的装配墙，每源边一个口。独立 shape 和 building 可调高度，已有标准建筑沿用其自身门洞规则。续画只应用于保留配方的装配。墙脚随首点定高，起伏地形需检查悬空与埋地。道具仅以简化体显示，未替换作品资源。门前后短程校验不能证明全图可达，也未执行所有新旧实体间的布尔碰撞处理。
- 预览以单项操作为单位，数据仍是标准 .zaojing。手绘原始采样、当前机位、撤销栈不随副本保存，续改依据为已拟合轮廓、边键和子件。未做硬件 GPU、引擎宿主、实景材质或神经增强评估。
