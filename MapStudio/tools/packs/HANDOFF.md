# 造境部件工坊 · 交接

2026-12-12 至 13 日，Windows 独立入口实测。源码只在 `tools/packs`、`app/packs`、`tests/packs` 与 `data/packs`。未改 SDK、主窗口、共享构建或桥接项目。

## 12 月 13 日联合复核 · 同一扇门的步行、导航与重开

取已交付的雀替敞门 `timber-gate.glb` 复测。公共 `openProject` 分别读取旧茶亭的 `release/market.zaojing`、`release/market-reopened.zaojing`，以及公共工作台确认补充门洞后的 `layers-portal01/approved.zaojing`、`layers-portal01/recovered.zaojing`。旧版两份世界数据深比一致，公共工作台确认版与其恢复版也一致。另从空工程经 `readPack → previewPack → approve` 导入同一门件，再经独立摆放提案确认，使用 `autosave` 保存、刷新页面、以 `recover` 从 IndexedDB 实际重开。恢复出的碰撞盒、通行结果、稳定 ID 和门洞声明均与确认时一致。核对的门件字节来自同一份 GLB，SHA-256 为 `78326d232b0db1327b8cc2403e14e1b226cb2423445cb804e67fd0caf49a8a73`。

单件场景保留前门 `market_52` 的实例坐标 `[0,0.18,3]`、转角 0°、原尺寸和原 ID，地面 Y=0。沿 X=0 从 Z=4.20 到 1.80 米，再反向走回。手动步行每步 0.08 米，导航用同起终点的双向直接连接。普通角色半径 0.25 米、身高 1.80 米，高个角色半径 0.15 米、身高 2.62 米，两者抬步上限均为 0.21 米。下表单元格同时覆盖 `walk` 与 `buildNavigation(...).route` 的正反两向。

| 单件输入与查询 | 碰撞盒 | 1.80 米角色 | 2.62 米角色 |
|---|---:|---|---|
| 旧存档直接公共编译 | 1 | 两向受阻 | 两向受阻 |
| 旧存档由工坊按 SHA-256 关联已验清单 | 3 | 两向通过 | 两向受阻 |
| 已声明门洞，修复前公共编译再经过旧工坊适配器 | 9 | 两向通过 | **两向误通过** |
| 修复后的新导入、确认后重开，公共与工坊分别查询 | 3 | 两向通过 | 两向受阻 |

**供主线复用的表示。** 清单给出中心开口宽 1.90 米、高 2.30 米，模型高度 3 米。`Asset.portal` 是模型局部、按原高度归一化的 `{width: 1.9/3, height: 2.3/3}`。同一实例的渲染与选取仍只有一个节点。公共 `compile` 得到三个直立盒，`center` 是世界 XZ，`half` 是 XZ 半尺寸，`low/high` 是世界 Y，单位为米。三盒同属 `market_52`，朝向随实例。

| 实体 | center | half | low | high |
|---|---|---|---:|---:|
| 过梁 | [0, 3] | [1.5, 0.149] | 2.48 | 3.18 |
| 左门垛 | [−1.225, 3] | [0.275, 0.149] | 0.18 | 2.48 |
| 右门垛 | [1.225, 3] | [0.275, 0.149] | 0.18 | 2.48 |

修复前再次切盒把中央过梁下缘从 Y=2.480 抬至 3.016667 米。修复在 `app/packs/index.ts` 的导入处写入归一化门洞。`app/packs/core.ts` 中的 `withOpenings` 直接使用已声明门洞的公共编译结果。旧项目按内容哈希取得同一声明，在只读数据上调用同一个 `compile`，仅取回相应实例的障碍数据。新、旧两端都由 SDK 计算物理盒。修复后高个角色正向停在 Z=3.32 米，反向停在 Z=2.68 米，导航两向给出 `overhead / market_52`。报告里的 2.48 米是地面到保守碰撞过梁的高度，上轮的 2.617 米是相对于实际脚底的网格净空。

**公共工作台对旧茶亭的迁移已复核。** 旧资产只有 `bounds` 和 `tops`。在旧茶亭上实际调用 `app/project-layers.ts` 的 `openingPreview(project)`，按已有的已验内容哈希提出 3 种素材的门洞补充。候选世界与工作台确认存档深比一致。用公共入口分别重读确认版和恢复版，前门均编译出相同的 3 个盒，工坊与公共入口的步行及导航读数逐项一致。主线接新包可直接使用 `readPack` 给出的声明和 `compile(world)`。工坊重复导入时按内容哈希保留原资产，已有茶亭应使用工作台的门洞恢复提案。[公共确认存档](C:/Users/26349/Documents/ZaojingReview/layers-portal01/approved.zaojing) · [公共恢复存档](C:/Users/26349/Documents/ZaojingReview/layers-portal01/recovered.zaojing)

**仍需主线接力的是茶亭门口的栈板。** 在完整旧茶亭关联清单后，以及公共迁移后的确认版、恢复版中，普通角色均能双向步行穿门，导航两向均拒绝。正向首次命中 `market_6`（排钉木栈板），采样点 `[0,0,3.193548]`，反向起点 `[0,0,1.8]` 即命中。该板高 0.180 米，中心 `[0,0,1.5]`。公共步行在此处略过低阻挡物，脚底查询返回地面 0 米，独立相机另取网格支撑高度。公共导航查询把板当实体障碍。主线需要让步行与导航读取一致的可站立面和抬步结果。报告中的 `archivedFull.workshop.walker` 和 `publicArchive.recovered.common.walker` 记录了首次阻挡点。单扇门的结果见 `imported` 和 `recovery`。

[修复前原始读数](C:/Users/26349/Documents/ZaojingReview/parts-20261212-arch01/door-cross-1213/before/door-cross.json) · [修复后原始读数](C:/Users/26349/Documents/ZaojingReview/parts-20261212-arch01/door-cross-1213/after/door-cross.json)

在 MapStudio 目录执行以下命令可复跑一轮。本机 Chrome 无头运行，使用隔离浏览器上下文和已有文件，结果写入 C 盘。复核脚本通过，另跑 7 项素材测试、5 项公共门洞测试及本线 TypeScript 检查，均通过。

```powershell
$root = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'ZaojingReview\parts-20261212-arch01'
$publicArchives = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'ZaojingReview\layers-portal01'
$trial = Join-Path $root ('door-cross-1213\repeat-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $trial
$env:TEMP = $trial
$env:TMP = $trial
node tests/packs/door-cross.mjs $root $trial $publicArchives
$env:PACK_OUTPUT = $root
node --import tsx --test tests/packs/pack.test.ts tests/portal.test.ts
```

## 先看作品

本机交付根目录为 [parts-20261212-arch01](C:/Users/26349/Documents/ZaojingReview/parts-20261212-arch01/)。下文的产物路径都相对此目录。

- [从空地到两处空间](C:/Users/26349/Documents/ZaojingReview/parts-20261212-arch01/release/process.jpg) · [逐件正背面对照](C:/Users/26349/Documents/ZaojingReview/parts-20261212-arch01/release/atlas.html) · [逐件来源、尺寸和使用条件](C:/Users/26349/Documents/ZaojingReview/parts-20261212-arch01/sources.html)
- [操作录像](C:/Users/26349/Documents/ZaojingReview/parts-20261212-arch01/release/edit.mp4) · [含 36 件素材的空场工程](C:/Users/26349/Documents/ZaojingReview/parts-20261212-arch01/release/library.zaojing) · [已有工程增量版](C:/Users/26349/Documents/ZaojingReview/parts-20261212-arch01/release/extended.zaojing)
- [花市茶亭工程](C:/Users/26349/Documents/ZaojingReview/parts-20261212-arch01/release/market.zaojing) · [穿过茶亭入口](C:/Users/26349/Documents/ZaojingReview/parts-20261212-arch01/release/market.mp4) · [港口检修间工程](C:/Users/26349/Documents/ZaojingReview/parts-20261212-arch01/release/yard.zaojing) · [走入检修间](C:/Users/26349/Documents/ZaojingReview/parts-20261212-arch01/release/yard.mp4)

在 PowerShell 中启动以下独立入口，打开打印出的回环网址。端口由操作系统分配。窗口关闭后可在终端按 Ctrl+C 结束这个独立进程。

```powershell
Set-Location -LiteralPath 'D:\Cdev\DirectorStudio\MapStudio'
$out = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'ZaojingReview\parts-20261212-arch01'
node tools/packs/serve.mjs $out
```

点「预览导入」，左侧可翻到背面，再切「看原版」。确认后可按名称、英文、标签和作者查找，点图片填米制位置试放。拖动环看、滚轮拉近、WASD 步行。点场内的分件可改位置、转向或移除。每次操作都可对照、放弃或确认。用全部部件试搭时，先从空场选一个样片。切换样片可重新打开 `release/library.zaojing`。按钮使用测试作者排好的布局。新作品也可从单件搭起。

## 盘点和依据

在 `tools/sources.json`、`data/credits.json` 核对 52 件 GLB、27 组纹理与 3 个环境。原库有树石、器物、家具与工业道具，常用建筑结构仍主要依赖程序建筑。`sdk/library.ts` 按自有资产注册整个模型，`app/files.ts` 的 `assetFrom` 从已解码的几何求尺寸、半径、支撑面和文件 ID，`renderer/library.ts` 在渲染时以 XZ 包围盒中心和最低点统一枢轴。结合 `docs/素材导入与检索.md`，本线从绘制时就分件，整栋模型和扫描套件都没有参与计数。

- [Müller 等，Procedural Modeling of Buildings](https://course.khoury.northeastern.edu/cs5150f13/readings/muller_buildings.pdf) 介绍由体量细分出立面的办法。这里让作者定义开间、承托面、净空和重复方向，形体与搭法分开存放。
- [Bethesda 的 GDC 模块化关卡复盘](https://www.gdcvault.com/play/1022930/-Fallout-4-s-Modular) 把套件和关卡迭代结合。本次用同一批部件做不同用途空间，检查入口、转角、内外立面与近景。
- [glTF 2.0 规范](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html)、[Khronos glTF Validator 开源实现](https://github.com/KhronosGroup/glTF-Validator) 与 [Asset Auditor](https://github.com/KhronosGroup/gltf-asset-auditor) 提供格式和用途约束的分层参考。本线自己检查受限静态 GLB 格式及拼接几何，没有运行官方全规范验证器。
- [Poly Haven 许可页](https://polyhaven.com/license) 与 [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) 说明贴图可修改、商用和再分发。几何是本项目新作，未给项目源码或原创几何对外改授 CC0。每包内的 `sources.html` 以部件 key 为锚点，链接第三方原页并列出作者。原稿为包内 `tools/packs/<包名>.mjs`，清单中 `source` 的 # 后是原稿里 part 的短名。

## 成果与实测

|分包|独立件|三角形合计|原始 GLB 字节|内容举例|
|---|---:|---:|---:|---|
|[朱木水榭](C:/Users/26349/Documents/ZaojingReview/parts-20261212-arch01/timber.zip)|12|16,680|6,969,932|夹木墙、通花窗、敞门、彩梁、瓦坡、山花、栈板、茶摊、帘、灯|
|[琉彩石庭](C:/Users/26349/Documents/ZaojingReview/parts-20261212-arch01/court.zip)|12|12,960|11,124,032|石拱、双窗、转角、槽柱、嵌花地坪、阔阶、篷、涌泉、花钵|
|[青港机修](C:/Users/26349/Documents/ZaojingReview/parts-20261212-arch01/foundry.zip)|12|31,904|7,440,136|压筋墙、检修门、桁架、排水屋面、踏步、护栏、卷线盘、虎钳台、吊架|

共 61,544 个三角形。每件均为独立、封闭实体组合，含底色、切线空间法线、ORM，细部也用常量色 PBR。有 10 组贴图实际进入 GLB。下载实跑了 wood 的底色、法线、粗糙度和 AO 四张原图，其余复用已有本机 CC0 文件。下载原图及库中已加工的 JPEG 是两条显式输入路径，重编码后哈希可能不同。重建本次同一批素材需用下方相同参数。集合共准备 13 组输入，未用贴图不进入分包。

- `manifest.json` 和三个分包清单含字节数、每件 SHA-256、作者、原尺寸、平移米数、比例、旋转角度、纹理关联及许可。贴图记录按材料 ID 关联到原始 URL、原文件与嵌入文件 SHA-256，保留图像尺寸。GLB 右手系，地面 XZ，+Y 向上，+Z 朝前。作图阶段直接用米，原点校正只平移。普通墙宽高均为 3 米，+Z 正朝观察者。坡屋面从 +Z 檐到 −Z 脊升 1 米，另一片绕 Y 转 180°。工业短梯从 +Z 向 −Z 升 1.08 米。
- `audit.json` 的 36 件均通过，无警告。包含 glTF 块、缓冲区、访问器、PBR 引用、法线与绕序、前后向三角形、边平衡、UV、尺寸、落点、3 个净空矩形、25 个拼接方向和 18 处支撑点。三角形指纹忽略材质、顶点次序与图元次序，以 0.01 毫米量化，36 个均不同。单件预算 12,000 三角形、5 MiB，图像最长边 512 像素。端面 96×96 采样，节距误差上限 1 毫米。门洞检查将声明的矩形每侧内收 1 厘米，测 XY 投影内有无阻挡。支撑误差上限 2 毫米。该检查不证明所有组合无穿插或通过完整导航烘焙。
- `release/review.json` 是浏览器实测记录。Chrome 158、1536×806、SwiftShader，Playwright 操作实际按钮和文件选择器。空工程放弃后素材、附件、节点、修订全为零。确认后再导入仍 36 件。检索「工业 通行」找到一件并试放。茶亭用 19 种共 61 个实例，检修间用 14 种共 68 个实例。两案各有 4 个保存机位，重开后另存的 world 与原版深比较一致。两份工程都带完整 36 件库。旧工程取自 `ZaojingReview/import/placed.zaojing`，保留原货箱和原资产，导入石庭 12 件，点选新增拱门再转 30°。独立副本 `extended.zaojing` 有 13 件素材、2 个节点。再次运行 `verify`，两案节点和资产与 `release` 分别一致。手工新建物件的 ID 在不同独立创作中依 SDK 生成。
- `release/walk.json` 从存档解出真实三角形，沿记录的起终点测 7.5 米直线，95 站、每步至多 8 厘米。用 15 根脚底射线及连续裁剪的 0.5 米宽、1.8 米高截面测可通行性。茶亭最窄处净高 2.617 米、最大踏升 0.180 米，检修间 2.301 米和 0.179 米。两案均无阻挡。测量限定无坡平地、独立刚体、仅绕 Y 旋转、原尺寸。该路线没有测侧面的高台楼梯连通。
- 首次交付的 7.5 米步行对照中，两案使用旧资产声明时都停在 Z≈3.417 米，工坊接入门洞数据后抵达 Z=−1.5 米。浅地板的相机高度另取网格支撑。当前 SDK 支持的声明对应底部居中、直立贯通的门洞。
- 复看发现工业屋顶翼板沿 X 超宽 4 厘米，已收回到开间。首轮主光漏开投影，已修正投影开关和阴影相机。茶亭 `take2/market-frames/88.jpg` 的山花上方亮缝来自椽底和望板落面差 52 毫米，已让两者共享构造高度，复看 `release/market-frames/88.jpg`。生成图册曾把 320 像素缩略图短暂画进主画面，已使用独立画布，复测主画布尺寸变化 0 次。
- 录屏 `release/edit.mp4` 按浏览器变化帧时间戳编码，25 fps、37 秒，含加载等待。两段漫游各 960×540、90 帧、18 fps、5 秒，以 1.5 米/秒步行。逐帧缓存及读回约 54.89 秒和 77.98 秒，约 1.64 与 1.15 帧/秒，18 fps 是成片速率。实际播放 1× 的统计在 `release/playback.json`，操作与茶亭未丢帧，检修间 90 帧解码、播放时丢 1 帧。`*-playback.jpg` 为从解码视频抽取的回看图。没有占用物理 GPU、请求模型、调用付费服务或接入 Unity、Unreal、导演片场。没有 GPU 抓帧结果。

## 公共接入

从 MapStudio 根的 TS 入口按下列方式引入。独立入口 `tests/packs/start.ts` 和 `app/packs/workshop.ts` 已实际调用相同接口。用本机服务把选定的清单与同目录 GLB 暴露成静态资源，或用文件选择器提供同名 Blob。分包 ZIP 解开后是独立的 manifest.json 和 12 件 GLB。独立页面从本机产物目录的总清单及三个分包清单加载。ZIP 不是 .zaojing。

```ts
import {Session, blank, compile} from './sdk/index.js'
import {readPack, previewPack, parseManifest, place, withOpenings, search} from './app/packs/index.js'
import {saveProject} from './app/files.js'

const session = new Session(blank())
let media = new Map<string, Blob>()
const base = session.revision
const manifest = await (await fetch('/manifest.json')).json()
const files = new Map<string, Blob>()
for (const p of parseManifest(manifest).items) {
  const r = await fetch('/' + p.file)
  if (r.ok) files.set(p.file, await r.blob())
}
const pack = await readPack(manifest, files)
const result = previewPack(session, media, pack, base)
console.table(pack.stats)
if (result.proposal) {
  const id = result.proposal.id
  // UI 分别显示 session.world + media 与 result.proposal.world + result.media。
  // 只将下面两个回调绑定到对应按钮。
  const accept = () => { session.approve(id); media = result.media! }
  const cancel = () => session.discard(id)
}
const matches = search(result.entries, '门洞')
function tryPlace() { // 在上次导入确认后，由摆放按钮调用
  const ops = place(result.entries, [{key:'timber-gate',id:'opening_1',at:[2,0,-1],yaw:90}])
  return session.propose(ops, '摆放敞门')
}
function collisionForCommittedWorld() {
  return withOpenings(compile(session.world), pack.entries.map(e => e.part))
}
async function saveConfirmed() {
  if (!session.preview) return saveProject(session.world, media)
}
```

`readPack(manifest, files)` 在浏览器复用 `assetFrom`，缺件一次报告，哈希不符则指出文件。返回 `entries`、按内容哈希索引的 `media` 和 `stats`。每个 entry 是 `{part, asset}`，其中 `part` 是清单项，`asset` 为已有世界格式。重复引入时用 `result.entries`，已有相同哈希的资产保留原名和原 ID，全部重复时没有新提案。已有资产高度不符会明确报错。只在原提案确认后交换媒体引用。`app/packs/core.ts` 只依赖 SDK 和 Zod，负责数据、检索、操作与门洞。解码、预览渲染、测试内容和本地工具分别隔离。

主线程接入选包时可复用已有预览层及暂存媒体的确认与放弃逻辑。新导入的 world@1 自有资产携带 `portal`，公共编译可直接生成门洞碰撞。旧工程的清单关联和支撑面差异见本文开头的联合复核。独立视窗支持平地物件，使用 `compile`、`Models.instances` 与 `instanceGroups` 以及独立光照。美术为风格化套件，地平线与背景布景较简，贴图细节和组合检查仍有提升空间。

## 从原始输入复跑

使用现有 Node 24、项目依赖、Python 的 Pillow 和 NumPy、本机 Chrome 与 FFmpeg。以下命令在新的文档子目录中执行。省略 `--download wood` 时全部从本地库重建，单独写 `--download` 则依来源锁下载全部原图。若没有旧工程测试文件，可不传最后的 `$existing`，此时不会生成增量版。

```powershell
Set-Location -LiteralPath 'D:\Cdev\DirectorStudio\MapStudio'
$review = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'ZaojingReview'
$out = Join-Path $review ('parts-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $out
$env:TEMP = $out
$env:TMP = $out
$env:PACK_OUTPUT = $out
$existing = Join-Path $review 'import\placed.zaojing'
python -B tools/packs/textures.py $out --download wood
node tools/packs/build.mjs $out
python -B tools/packs/audit.py $out
node --import tsx --test tests/packs/pack.test.ts
node node_modules/typescript/bin/tsc --noEmit --target es2022 --module esnext --lib ES2023,DOM,DOM.Iterable --moduleResolution Bundler --strict --skipLibCheck --types node,react,react-dom tests/packs/start.ts tests/packs/pack.test.ts
node tests/packs/review.mjs $out release $existing
python -B tools/packs/walk.py "$out/release"
node tests/packs/film.mjs $out release
node tools/packs/deliver.mjs $out release
node tests/packs/play.mjs "$out/release"
```

最终 7 项单测通过，本线与 MapStudio 全量 `tsc --noEmit` 最后一次都返回 0。包含缺件、许可、哈希、重复、过期提案、锁定、不同旋转和缩放。内容模数、材质金属度与重复米数取自 `data/packs/kit.json`，生成器不按资产名分支。把入口和实墙改名、移至另一处并旋转，0.6 倍入口因净高不足被挡住，1.35 倍可走，实墙两种比例都保持阻挡。将参数移回清单后重建的 36 项含哈希在内完全一致。发布工具把三包解开后重新核对每件文件指纹，ZIP 本身的哈希在 `release.json`，压缩包时间戳可变。
