# 小景工坊

选几件小物搭一组，留在原地或另存作品卡。换工程后可以反复试放、换朝向、拆开某一份再微调。每份都能在普通造境工程中继续编辑。

## 打开和上手

在 MapStudio 目录运行以下命令，脚本只使用本机 48233 和独立 Chrome 资料目录。服务已经在运行时直接复用。默认 Node、Chrome 和 MapStudio 已有依赖可用。也可用环境变量 `ZAOJING_BROWSER` 指定 Chrome 路径。

```powershell
powershell.exe -NoProfile -File .\experiments\minisets\start.ps1
```

入口是 [小景工坊](http://127.0.0.1:48233/)。从普通浏览器打开时，渲染设备和下载位置取决于浏览器设置。脚本与回归录制使用 SwiftShader。服务只读静态资源，保存由浏览器下载。工程不会自动覆盖磁盘文件。关闭页面前请保存工程，作品卡单独保存在该浏览器的本机作品架，换浏览器请导出卡。

1. 选「茶桌」，点「试放在地面」并确认。选「水壶」，点三维桌面。再从右栏选桌，选「木碗」后点「放在茶桌上」。下方的物件必须已经确认。
2. 选木凳，填 X 为 1.35 米、Z 为 0 米，试放并确认。勾选四件，填作品名。「在原地成组」只改组归属。「存成作品卡」会预览单独的小景，确认后收入作品架，原工程不变。
3. 新建缓坡草地，选卡。填 X 为 1.5、Z 为 −3、转角为 90°，试放整组。对照原版、返回预览、确认。再填 Z 为 3、转角为 −90°。若换过走位导致悬空，按提示另选一处。
4. 选第一组任意一件，点「拆开这组」并确认。单选水壶，输入「向东 8 厘米」，试调、确认，检查背面，再撤销或重做。拆组保留承托，移动桌子仍会带动壶、碗。按住 Shift 可在视口多选。拖动旋转，右键平移，滚轮缩放。
5. 「打开工程」和「导入作品卡」分别打开整份作品和把卡加入作品架。两者都使用 `.zaojing`，卡本身也可以当独立工程打开。切换工程会保留本页撤销记录。作品架有单独的最近一次撤回或恢复按钮。

## 主线最小接法

`sdk.ts` 只引用 SDK。使用当前 Session 的不可变 world，选择源节点 ID。下面两段由宿主依次在用户操作事件中调用。

```ts
import {Session, type World} from '../../sdk/index.js'
import {capture, miniSite, placeCard, stage, splitHere, byWords} from './sdk.js'

// 点击存卡后显示这个独立 World，用户确认后再入库。
// manifest 是工程已有的 assemblies.json 解析结果，没有则省略。
function draftCard(source: Session, ids: string[], title: string, manifest?: unknown) {
  return capture(miniSite(source.world, manifest), ids, title)
}

function previewCopy(target: Session, card: World, manifest?: unknown, hashes = new Set<string>()) {
  const site = miniSite(target.world, manifest)
  const plan = placeCard(site, card, [1.5, -3], 90, hashes)
  const review = stage(target, plan, manifest)
  // 同一机位显示 target.world 与 review.world，plan.ids 用于高亮
  return {review, ids: plan.ids, notes: plan.notes,
    confirm: () => target.approve(review.id),
    discard: () => target.discard(review.id)}
}
```

- 原地成组用 `groupHere(site, ids, title)`，拆开用 `splitHere(site, memberId)`，单件移动用 `adjust(site, id, [dx, dz], yawDelta)` 或 `byWords(site, id, '向东 8 厘米')`。简短中文只支持东西南北平移、左转右转和明确数值单位，拒绝混合命令。单件摆放用 `putProp(site, assetId, [x,z], yaw, parentId?)`，有承托时由 `arrangeOn` 找可用位置，朝向相对底座。每个计划都交给 `stage`。用最新快照重新计算下一步。撤销和重做使用 `Session.undo()/redo()` 返回的提案，仍需确认。
- 所有物理预览都要走 `stage`。它检查当前快照、已有待审提案、另组和散布变化、地面、边界、障碍及承托。如果工程有拼装附件，前后都传同一份 manifest。复用 `AssemblyBook` 的配方、门洞检查和 `compileAssembly` 分段查询。不要直接把裸 ops 写到工程。主线如持有自己的 AssemblyBook，需由它执行最终事务并跟踪附件，避免绕过其快照记录。
- UI 可复用 `app/files.ts` 的 `openProject/saveProject/referenced`。只取卡使用的媒体。自有模型需要宿主先按原包做 SHA-256 与 GLB 校验，并把已核验摘要集合传给 `placeCard`，确认时一并保留对应 Blob。目标工程缺模型会提议新增。相同 ID 的文件、尺寸或元数据不一致则拒绝。外部附件不按名字猜测。不随卡带入源图板或拼装附件。浏览器测试验证了原工程图板字节，跨卡携带自有模型仅用合成资产记录做了 SDK 测试。
- 本原型没有改主入口、公共 Session、依赖或宿主工程。独立入口由 `serve.mjs` 构建到指定 MAP_DIST。`ui.tsx` 负责确认、工程切换和本机作品架，`view.ts` 复用现有三维模型、地形、光照组件和视线检查。视口使用固定审阅光和按需重绘。自动取景先看同一承托上的物件是否互挡，再查建筑等遮挡。多于 16 件或复杂遮挡请手动转看。

## 数据、落地和限制

卡沿用 `zaojing/world@1` 和普通 `world.json`。米制右手系，Y 朝上，X 向东，Z 向南，正角按 SDK 的 +Y 旋转，单位度。卡的 X/Z 原点取无父件支点的外接矩形中心。以最低落地支点为共同高度零点，取原工程编译后的高度差。显式保留模型变体、尺寸和颜色。落地根件为 surface，悬置根件为 absolute，rest 子件保留原支撑模型的未缩放局部坐标和相对朝向。复制给每件换新 ID，重绑 rest，每份单独一个 group。分组标记只使用现有 group 字段。各份独立编辑，改卡不会批量更新旧副本。

一次 2 至 128 件，限可见独立模型、普通不可行走形体和灯光，至少一个真实落地支点。保留外部组，不接管拼造型、路径挂接或散布子实例。需完整选择承托链和本工具的组。锁定、残缺、缺失资产、未知附件以及会改变外部散布的方案均会被拦截或要求回原工具。普通工程附件原样随包保存。受支持的底座来自 SDK 已量测台面，拆组不解除 rest。

复制仅求一次竖向平移，保持内部相对高度。地形附近向上约 0.4 米内查询可用行走面，沿用 SDK 的楼梯和道路规则。落脚点高差造成的中心悬空超过 4 厘米就拒绝。每件再看平面包围盒中心、四角和边中点，地面上穿余量 2.5 厘米，向下悬空余量 4 厘米加 2 毫米接触容差。上述是原型的保守筛查阈值，可在 SDK 中调整。它无法证明每根桌腿完全贴合，也无法保证细小缝隙、任意旋转网格或采样点之间没有相交。场景再次改变地形后，surface 根件会按宿主规则分别重算，组没有永久的刚体约束。已有非绑定的高处物件无法从几何可靠还原承托意图，请先在原工程建立绑定。

方法参考 [Epic 的关卡实例工作流](https://dev.epicgames.com/documentation/en-us/unreal-engine/level-instancing-in-unreal-engine) 中的就地编辑与拆分，结合 [Holodeck 2.0 论文](https://arxiv.org/abs/2508.05899) 和 [公开实现](https://github.com/bzx20/Holodeck2.0) 中的空间约束思路。此处采用确定性的约束与普通分件副本。没有外发素材、调用模型或加入神经增强。

## 实测结果

证据根目录为 `C:/Users/26349/Documents/ZaojingReview/MiniSets-1213/`。设备为 AMD Ryzen 9 8945HX，Node 24.13，Chrome 1440 × 900，ANGLE SwiftShader 软件渲染。使用 Playwright 点击、填写、勾选、上传和下载，CDP 记录屏幕变化，FFmpeg 按真实时间戳保留等待，H.264 每秒 30 帧封装。主录制 247 次屏幕事件，复拍 61 次。画面未变时重复上一帧，加载已有工程可等数十秒，不能将封装帧率当作渲染帧率。没有跑 GPU 或 RenderDoc。

| 文件 | 可以核对的内容 |
| --- | --- |
| `process.jpg`、`checks.json` | 九格实录过程图、源与目标三维位置误差、支点间隙、8 件位移和录像索引 |
| `test.log`、`garden.json`、`mountain.json` | 10 项 SDK 测试通过。只读《风过枫径》128 节点和《山路来信》8 节点，均试放 ±90° 后放弃。覆盖三层承托、缩放、锁、失败回滚、拼装、旧提案和素材冲突 |
| `place-split.mp4` | 主录制 01:31 到 02:46 连续原速截取，集中看换位、复制、拆组和微调 |
| `run2/work.mp4` | 8 分 57 秒。约 00:31 桌上叠放，01:22 作品卡，01:35 拦截不平地面，02:03 双向副本，02:21 拆开，02:29 挪壶，02:43 背面，04:11 室内，06:20 设备卡 |
| `run2/table.zaojing`、`run2/tea-card.zaojing`、`run2/utility-card.zaojing`、`run2/mixed.zaojing` | 原地成组、茶席卡、设备卡及交换结果。撤回收藏再恢复，刷新、移除与导入都实测。预览未确认时另存的 `before.zaojing` 仍有 0 个节点 |
| `run2/two-copies.zaojing`、`run2/hills.zaojing`、`run2/reopened.zaojing` | 原地高差约 6.5 厘米的尝试被拦截。换位后两组最大支点离地分别为 1.27 和 21.20 毫米。整组相对位置误差小于 10⁻⁷ 米。第一组拆开，壶向东移动 0.08 米，其他 7 件零位移。撤销、重做、重开数据一致 |
| `run1/17-in-context.jpg`、`exchange2/work.mp4` | 首轮相机停在墙外。用首轮原卡在相同坐标和角度复拍，约 02:42 看室内实物，02:51 原版，04:00 确认结果。复拍 4 分 36 秒。两次录制分别留有 `review.jpg` 抽帧和原始帧目录 |
| `exchange2/inside.zaojing`、`exchange2/inside-reopened.zaojing` | 《山路来信》8 件保留，新增 4 件，附件逐字节比对，通过重开。用右栏选任一茶席物件，选中整组后点「看近些」 |

## 复现

在 MapStudio 目录用 PowerShell 先启动本页，然后执行以下命令。原样重跑需相邻目录的 `pattern-ui03/garden.zaojing` 和 `workshop/mountain.zaojing`。独立交互不依赖这两份文件。缺少样本时两项交叉测试会明确跳过。录屏需已有 FFmpeg、Chrome、playwright-core。示例使用新输出目录名，避免覆盖原录像。

```powershell
$p = Join-Path $env:USERPROFILE 'Documents\ZaojingReview\MiniSets-1213'
$env:TEMP = $env:TMP = $p
$env:MAP_DIST = Join-Path $p 'dist'
node node_modules/typescript/bin/tsc --noEmit -p experiments/minisets
node --import tsx --test experiments/minisets/sdk.test.ts
node experiments/minisets/serve.mjs --build
node experiments/minisets/review.mjs replay
$env:CARD_RUN = 'replay'
node experiments/minisets/review.mjs reframe --exchange
node --import tsx experiments/minisets/evidence.mts replay reframe
```

`--build` 仅更新独立静态包。复拍脚本默认使用 `run1/tea-card.zaojing`，可用 CARD_RUN 改为新录制。证据脚本重写根目录的过程图和检查 JSON。如需保留旧版请使用另一份专属输出目录。现场使用的浏览器测试资料和所有大文件只放在 C 盘。
