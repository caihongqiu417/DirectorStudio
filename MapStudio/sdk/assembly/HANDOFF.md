# 造境 · 拼造型交接

## 2026-12-13 公共工作台往返复验 · 修后两份通过

公共入口已接入扩展保留。本节取代前文关于公共保存仍待接线的早期状态，造型工具面板仍由独立入口提供。

复现用 [roundtrip.mjs](../../tests/assembly/roundtrip.mjs) 在内存构建实际 `app/index.tsx`。每份源包只读入内存，分别使用临时 Chrome 上下文打开工程、看预览、确认写入、点击保存，把下载写入 C 盘新目录，再由 Node 独立调用 `AssemblyBook` 和 `inspectAssembly` 重建并逐件比较。网络由测试截获，仅加载本地前端与静态资源，AI 状态设为未连接。使用 SwiftShader，没接触真实浏览器档案、共用产物和服务。修前 pair 的初次浏览器操作等待超时，单独重试后取得实际下载，修后两份在同一次运行中完成，退出码 0。

| 源工程 | 修前公共重存后 | 修后公共重存后 |
|---|---|---|
| [pair](C:/Users/26349/Documents/ZaojingReview/Assembly-1212-7da1/run-1797089816035/pair.zaojing) | 74/74 ID 和换色保留，2 份配方、74 个子件映射均丢失 | 74/74 ID、2 份配方、74 个子件映射、单件 vermillion 覆盖全部保留 |
| [拆件版 reopened](C:/Users/26349/Documents/ZaojingReview/Assembly-1212-7da1/run-1797089816035/reopened.zaojing) | 74/74 ID 和石雕 GLB 保留，1 份配方、37 个子件映射、36 条拆件接触均丢失 | 74/74 ID、1 份配方、37 个子件映射、36 条拆件接触与石雕 GLB 全部保留 |

两份工程的同一件 `asm_3e2bfd59d7514102_p0_l0_0` 在 pair 中换色，拆开后替换为 statue。两次测试的 world 均逐项一致，ID 顺序未变。修前 ZIP 均只剩 world.json；修后两份 assemblies.json 各自与来源逐字节一致，子件映射按完整内容复核通过。两份原件的 SHA-256 在修前和修后测试中都保持原值。公共重存的 ZIP 容器本身哈希不同。

- [修前 pair](C:/Users/26349/Documents/ZaojingReview/Assembly-1212-7da1/public-roundtrip-s1y8Ix/audit.json) 和 [修前拆件版](C:/Users/26349/Documents/ZaojingReview/Assembly-1212-7da1/public-roundtrip-6pahIu/audit.json) 留有两份原件的 SHA-256、ZIP 成员与对象比较。
- [修后完整记录](C:/Users/26349/Documents/ZaojingReview/Assembly-1212-7da1/public-roundtrip-4Jcsbk/audit.json) 同时记录主线三个文件的 SHA-256 和两份映射哈希。可下载 [pair 公共副本](C:/Users/26349/Documents/ZaojingReview/Assembly-1212-7da1/public-roundtrip-4Jcsbk/pair-public.zaojing) 和 [拆件版公共副本](C:/Users/26349/Documents/ZaojingReview/Assembly-1212-7da1/public-roundtrip-4Jcsbk/reopened-public.zaojing)。

```powershell
Set-Location -LiteralPath D:\Cdev\DirectorStudio\MapStudio
$env:ASSEMBLY_REVIEW = 'C:\Users\26349\Documents\ZaojingReview\Assembly-1212-7da1'
$env:TEMP = $env:ASSEMBLY_REVIEW
$env:TMP = $env:TEMP
node --import tsx tests/assembly/roundtrip.mjs "$env:ASSEMBLY_REVIEW\run-1797089816035"
```

根因在公共工程数据边界。旧 openProject 只返回 world 与 media，随后 saveProject 无从拿到源配方。主线现已在 `app/project-layers.ts` 提取并校验扩展，`app/files.ts` 读写扩展，`app/workspace.ts` 在确认打开时切换并传给保存。本轮公共重存问题已闭环。建议主线把这两份样本作为回归，保留扩展字节及映射比较，继续在 `tests/extension-player.mjs` 覆盖自动恢复、取消打开、环境编辑后撤销重做和跨工程切换。本次只验了公共打开、确认、重存、独立 SDK 重开。单独导出 world.json 仍缺配方，已丢失配方的历史副本需找回原始 .zaojing。

## 独立入口初次交付记录

只写了 MapStudio 下的 `sdk/assembly`、`app/assembly`、`renderer/assembly` 和 `tests/assembly`。独立入口实测，尚未并入公共工作台。以下命令从 MapStudio 执行。

## 先看成品

本机交付根目录为 `C:\Users\26349\Documents\ZaojingReview\Assembly-1212-7da1`。请使用下面两次最终输出。早期试验目录保留排查记录，期间调整过生成算法，旧试验配方不能代表最终格式。

- [高清过程图](C:/Users/26349/Documents/ZaojingReview/Assembly-1212-7da1/run-1797089816035/process.jpg) 和 [原速录制](C:/Users/26349/Documents/ZaojingReview/Assembly-1212-7da1/run-1797089816035/normal.mp4) 来自 Playwright 操作 Chrome。过程图前八格来自本次操作，末格是另一个 SDK 样例的实机图。
- [最终可编辑工程](C:/Users/26349/Documents/ZaojingReview/Assembly-1212-7da1/run-1797089816035/reopened.zaojing) 中，原组仍能调层高，副本已拆开并替换一件 GLB。[两组都保留配方](C:/Users/26349/Documents/ZaojingReview/Assembly-1212-7da1/run-1797089816035/pair.zaojing) 的版本适合复查复制隔离。[已有工程追加回廊](C:/Users/26349/Documents/ZaojingReview/Assembly-1212-7da1/run-1797089816035/existing-extended.zaojing) 保留原来 14 件，另加 76 件。
- [五个工程和各自的全景、背面](C:/Users/26349/Documents/ZaojingReview/Assembly-1212-7da1/gallery-1797089402818/) 依次为 court 院落 192 件、arc 弯廊 111 件、ledge 沿崖栈道 176 件、cross 架空交叉 96 件、solid 凹形展台 3 件。它们由测试脚本用 SDK 构造，经过提案、测试断言和模拟确认，再从桌面入口打开拍摄。
- [专项测试日志](C:/Users/26349/Documents/ZaojingReview/Assembly-1212-7da1/tests.log) 和 [录制时间、资源请求与错误](C:/Users/26349/Documents/ZaojingReview/Assembly-1212-7da1/run-1797089816035/report.json) 可供复核。

## 启动和复现

```powershell
Set-Location -LiteralPath D:\Cdev\DirectorStudio\MapStudio
$env:ASSEMBLY_REVIEW = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'ZaojingReview\Assembly-1212-7da1'
$env:TEMP = $env:ASSEMBLY_REVIEW
$env:TMP = $env:TEMP
node tests/assembly/serve.mjs
```

打开打印的本机地址。入口使用已有 esbuild 在内存打包，监听 127.0.0.1 的空闲高端口。Ctrl+C 只关闭这一进程。录制脚本自己启动独立入口，不依赖公共服务，不用重复启动。选择工具后左键点零件，斜视下左拖环绕、右拖平移、滚轮缩放。俯视左拖平移。画线时依次点转角，点回起点或点「围起来」闭环。默认半米网格，可关，转角吸附半径 0.35 米。先预览，点「看原版」比较，再回到预览点「采用」或「放弃」。从已采用的折线点「接着画」续接。选「这里留口」后点墙面或墙顶。复制时点地面指定副本中心，拆开后点一件换材质或模型。

```powershell
node --import tsx --test --test-concurrency=1 tests/assembly/*.test.ts
node node_modules/typescript/bin/tsc --strict --lib es2023,dom,dom.iterable --noEmit --target es2022 --module esnext --moduleResolution bundler --jsx react-jsx --skipLibCheck --types node,react,react-dom --resolveJsonModule app/assembly/index.tsx (Get-ChildItem tests/assembly/*.ts).FullName
$env:ASSEMBLY_EXISTING = Join-Path (Split-Path $env:ASSEMBLY_REVIEW) 'dock-portal02\dressed.zaojing'
node tests/assembly/replay.mjs
node --import tsx tests/assembly/gallery.mjs
$run = (Get-ChildItem $env:ASSEMBLY_REVIEW -Directory -Filter run-* | Sort-Object Name -Descending | Select-Object -First 1).FullName
$gallery = (Get-ChildItem $env:ASSEMBLY_REVIEW -Directory -Filter gallery-* | Sort-Object Name -Descending | Select-Object -First 1).FullName
node tests/assembly/sheet.mjs $run $gallery
```

复用 Node 24.13.0、Chrome 158.0.8127.37、FFmpeg、本机微软雅黑。浏览器路径可用 `ZAOJING_BROWSER` 指定。录制与样例各建一个新目录，不覆盖以前的工程。旧工程文件不存在时 replay 跳过旧工程段，交付这次实际执行过该段。sheet 需要该段的实机截图。文件校验用原生 openProject，媒体保留原来的哈希。没有上传工程或调用模型、付费服务、Unity、Unreal、StudioBridge、硬件 GPU。

## 接入方可直接调用的接口

独立入口实际使用 [desk.ts](../../app/assembly/desk.ts)、[files.ts](../../app/assembly/files.ts)、[AssemblyView](../../renderer/assembly/index.ts)。SDK 的导入路径以下按 `MapStudio/app/` 下的调用文件书写。公共接入只需要一个会话，`book.session` 就是现有 Session 类型。若宿主已有实例，初始化时改由组合适配器持有它，勿并行维护两个确认头。下面的函数让 UI 在用户点击时消费对应的提案 ID。

```ts
import { blank, compile, walk } from '../sdk/index.js'
import { AssemblyBook, buildAssembly, reviseAssembly, revisionSchema,
  replacePiece, sectionsAt } from '../sdk/assembly/index.js'

const book = new AssemblyBook(blank())
const s = book.session
const shape = buildAssembly(compile(s.world), {
  points: [[-6,0],[6,0],[6,-5]], keys: ['front','return','end']
}, {
  kind: 'wall', height: 3, thickness: .28, levels: 1, bay: 2.5,
  openings: [{edge:'front', t:.5, width:1.6, height:2.2}]
})
const preview = book.stage(shape,'预览折墙')  // 内部调用 s.propose
const compare = (original:boolean) => compile(original ? s.world : preview.world)
const onAccept = () => s.approve(preview.id)
const onCancel = () => s.discard(preview.id)

// 仅在第一步已确认后，由下一次输入调用以下函数。每次选一个动作再走比较与确认
function raise(){
  const patch = revisionSchema.parse({parameters:{height:3.3}})
  return book.stage(reviseAssembly(compile(s.world),book.recipes[0],patch),'拉高一点')
}
function copy(){
  return book.stage(reviseAssembly(compile(s.world),book.recipes[0],{copy:[0,0,9]}),'另放一组')
}
function split(){
  return book.stage(reviseAssembly(compile(s.world),book.recipes[1],{split:true}),'拆开副本')
}
function replace(id:string, asset:string){
  return book.stage(replacePiece(compile(s.world),id,{asset}),'换一件')
}
function checkWalk(){
  return walk(book.walking(),[0,0,-1],0,2)
}
```

- `buildAssembly(site,sketch,parameters)` 与 `reviseAssembly(site,recipe,change)` 只产出候选。结果有 `ops: Op[]`、`recipe`、`children[局部键]`、`prisms`、`passages`、`feedback`、`length`、`grade`。`children` 可追到节点 ID、源边、层和作用。约束不成立抛 AssemblyError，带 feedback 和可用的边键。结构输入错误由 Zod 报出。门洞预检在临时 Session 提案上进行，必定 discard，不动宿主的待审方案。
- 右手系，米制，Y 向上，二维为 XZ，角度为度。无 origin 时接收世界笔迹，以包围框中心和首点地面高程建立局部系。显式 `origin:[x,y,z]` 时 points 为局部点，yaw 是向世界放置的旋转。`keys[i]` 标识从该点出发的源边，默认 p0、p1 等。调整拓扑时调用方应保留未变顶点的键，为新顶点另设键。`t` 为原边从起点量起的 0–1 比例，曲线接头附近的门会向可用直段内移动并报告距离。
- `kind` 可选 wall、solid、deck、corridor。`height` 是单层高度，`thickness` 为墙或铺板总厚度，`levels` 是层数，`width` 为走道全宽，`bay` 为目标分跨上限，`gap` 是上层铺板分缝宽度，`lift` 相对源原点高程，`rise` 为终点相对起点的总抬升，全部长度用米。`smooth` 是 0–1 切角系数。`grade` 为扣除水平接头后的升程与水平长度之比。`parameters.finishes` 用局部键设置单件覆盖，整体参数修改保留未触及字段。复制平移量按世界 XYZ 给出，独立新组 ID，拆开保留原子件 ID。
- `prisms` 是逐件、可序列化的物理截面数据。棱柱在局部 XZ 轮廓上沿 Y 拉伸，先绕 Z 倾斜，再绕 Y 转向，最后平移到底面中心。`sectionsAt(prism,[x,z])` 给出世界竖线相交的所有高程区间。斜坡、板缝的短端面、凹形、上覆屋面共用相同数学定义。门内没有任何整墙节点或整面碰撞。原版 walk 也能直接穿门。`book.walking(radius)` 把组合和已拆开的形体截面接给现有 walk，默认半径 0.28 米。手动指定其它半径时也把同一半径传给 walk。旧版 compile 单独调用不认识组合坡板和凹槽。
- 普通操作也走 `book.stage(ops,label)`。历史预览仍是 `s.undo()` / `s.redo()`，同样需要 approve 或 discard。`book.save()` 仅接受确认头，进行中的预览会拒绝保存。不可变 World 快照和对应配方一起回退。GLB 单件替换沿用底面中心、朝向，按库内原始高度显示。

## 工程格式和公共接线

1. 公共入口未改。需要分发 SDK 时由主线程增加 `./assembly` 子入口，指向 `sdk/assembly/index.ts` 的构建产物。当前内部从 `../index.js` 复用核心。若主入口要直接重导出，先把内部依赖改成具体模块，避免初始化环。命令工具把 `sketchSchema`、`parameterSchema`、`revisionSchema` 接到结构化输入，和鼠标操作调用同一个构造函数。已测结构化参数，没有接语言模型或改公共 actionSchema。
2. 工作台在建立工程时使用 `new AssemblyBook(world,manifest)`，将原 stage 交给 book.stage，确认、丢弃和历史操作沿用 Session。`new AssemblyView(canvas,onPick,media)` 后用 `view.show(compile(world))` 切换原版与方案，`view.mark(id,points,closed,drawing)` 提供选中与笔迹。独立页面在挂载时设置 Zod 无动态代码校验模式，公共入口无需导入该独立页面的全局设置。
3. 压缩包继续保留严格的 `world.json` 和 `media/<hash>`。`assemblies.json` 单独存 `{format:'zaojing/assemblies@1',recipes,loose}`。loose 保留拆开后仍属实体的接触用途，替换成 GLB 时转回库内碰撞。`import {readBook,saveBook} from './assembly/files.js'`，打开调用 `await readBook(file)` 得到 book 和 media，保存调用 `await saveBook(book,media)` 得到 Blob。普通 JSON 或无配方的旧工程可以打开。旧工作台重存会丢附加文件，只剩独立节点；原始轮廓无法从烘焙几何可靠反推。迁移应先在公共压缩包、自动保存和历史中透传附加文件，再考虑 world 新版本中的显式组合表。配方与实物冲突会拒绝重建，请保留原包，单开 world.json 可取回形体。
4. 公共行走、导航与宿主导出要纳入同一批棱柱。当前独立入口仅在查询处接入原 walk，未修改 Ground、导航构图或公共导出器。永久接线应在公共编译时注册棱柱和稳定 ID，同一件只生成一份碰撞；行走、导航和交换层都读取相同来源。

## 复验记录与边界

- 共 43 项专项测试通过，严格 TS 检查覆盖独立入口、渲染、SDK 及本线所有 TS 测试，未跑并行工作区的全量构建。包含 12 个数据驱动的几何场景，另测门两侧实际三角面、偏心窄门、超高阻挡、锁、旧配方、反向斜坡、三层、拆后重开和跨向变换。
- 发现 10 米直段在世界空间旋转 41.5° 后量为 10.000000000000002 米，导致 4 跨误切 5 跨。直墙 10 件变 12 件，坡道 42 件变 52 件。90° 弯廊有 6 段误切 7 段。现以局部笔迹求解，长度和角度的离散决定按整数微单位，世界放置在末端进行。尺寸输出保留 8 位小数，位姿保留 10 位，重建使用规范化节点严格相等。9 项原先失败的方向和尺度测试全通过，已有弯廊转向预览增删均为 0。五个 Node 工程在 Chrome 重开，六个浏览器导出工程连同五个样例用 Node 反向读取和编译通过。
- 10 米走道上升 4 米时曾在约 3.61 米撞上水平梁盒。倾斜板缝曾只查顶面，漏掉端面。现在从拉伸体求真实截面。40% 有顶坡道双向走完，板缝 4 个位置和完整路线对照 Three 三角形射线。落在端棱的单点交集也参与支撑。默认步行半径 0.28 米、身高 1.75 米。旧工程 14 个节点内容逐项相同，未验证原有每条交通路线。
- AMD Ryzen 9 8945HX，Chrome 使用 SwiftShader，1440×900。最终 normal.mp4 长 50.125 秒，24 帧/秒，1203 个编码帧。按 Chrome 的 188 次画面更新及其时间戳保留操作节奏，静止时重复帧，带指针位置提示。穿门使用胶囊，1.2 米/秒，SDK 等时采样约 60 Hz，1.90 秒实际绘制 17 帧。已复看全段抽帧和穿门近景。不是角色动捕或硬件性能测评。无 RenderDoc 事件或像素历史。
- 仍有限制。每条原始直边至多一个门，需多门时可增加控制点。曲线用二次圆角近似，急折和内侧无余量的输入会报告冲突。走道按指定高差建模，未自动生成上下层楼梯或适配任意崖壁。屋面为实体平盖或沿坡连续铺设，未实现任意多坡屋顶。衔接是续画、端点吸附，跨组移动不建立永久铰接。GLB 替换不自动变形或补齐承重结构。未做全场布尔求交、任意网格连续碰撞或承重计算。独立视口采用带高程的设计网格与工作灯，未复刻主视口地貌材质、天气和所有灯光。

## 依据

- [Müller 等的建筑过程建模论文](https://www.peterwonka.net/Publications/pdfs/2006.SG.Mueller.ProceduralModelingOfBuildings.final.pdf) 采用从轮廓到局部重复分件的思路，先确定尺寸、接口和开口，再安放可替换子件。
- [Clipper2 源码](https://github.com/AngusJohnson/Clipper2) 和 [斜接上限说明](https://angusj.com/clipper2/Docs/Units/Clipper.Offset/Classes/ClipperOffset/Properties/MiterLimit.htm) 用来核对尖角伸长的原因。本线自行计算共享斜切面和内侧可用长度，不引入库或静默截掉源线。
- [Epic City Sample 生成流程](https://dev.epicgames.com/documentation/en-us/unreal-engine/city-sample-quick-start-for-generating-a-city-and-freeway-using-houdini) 用于划分源线、参数、生成数据与显示职责。这里保留可重编译配方和宿主可消费的世界节点。
