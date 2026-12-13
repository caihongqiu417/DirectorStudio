# 可带走的搭配

入口为 `@director-studio/world-sdk/minisets`。搭配卡是普通 `zaojing/world@1`，保持右手系、Y 向上，地面坐标为 XZ，距离为米，朝向为绕 Y 轴旋转的角度。单个物件也能存卡，最多 128 件。

## 选取和试放

```js
import {Session, blank} from '@director-studio/world-sdk'
import {capture, captureIds, miniSite, placeCard, stage, findNearby} from '@director-studio/world-sdk/minisets'

// source 是已确认工程的 Session，selection 是用户点选的物件编号。
function collect(source, selection, title, manifest) {
  const site = miniSite(source.world, manifest)
  const ids = captureIds(site, selection)
  // 在界面展示完整成员。用户确认收藏才把卡和它引用的媒体存入宿主收藏夹。
  return capture(site, ids, title)
}

const target = new Session(blank())
function tryHere(card, at, verified, manifest) {
  const p = placeCard(miniSite(target.world, manifest), card, at, 0, verified)
  return stage(target, p, manifest)
}

// 用户主动选择找附近空地时调用。传入当前落地模式和朝向。
async function tryNearby(card, at, verified, manifest, signal, mode = 'rigid', yaw = 0) {
  const site = miniSite(target.world, manifest)
  const result = await findNearby(site, card, at, {verified, manifest, signal, mode, yaw})
  return {...result, preview: stage(target, result.plan, manifest)}
}

// 比较 target.world 和 preview.world。只在确认事件调用 target.approve(preview.id)，
// 放弃时调用 target.discard(preview.id)。另存仅使用 target.world。
```

普通分类标签只属于原工程。点击承托链中的任意一件会同时带走底座、上面所有层级的物件以及相关完整小组。需要在收藏前展示扩大的范围。锁定、隐藏、随路径移动、散布实例、建筑、可走地板和拼装零件需回到原工程处理。已确认的手动布置不会被收藏修改。拆组 `splitHere` 不会断开承托。传入上一次原始 Plan 作为 `placeCard` 第六个参数，可为预览微调保留新编号。独立新副本省略这个参数。

宿主用 `readCard` 读取卡。按每个自有模型的 SHA-256 核验本地 GLB 并校验内容和许可，将通过的摘要放进 `verified` 集合。导入卡时另检归档，遇到不识别的附件先提示打开完整工程。原工程的附件和媒体由宿主独立保存。有拼装记录时，`miniSite`、`findNearby`、`stage` 均传原 `assemblies.json` 的解析值。编号冲突时，目标工程保留已有模型，提案添加独立的新编号和对应引用。最终确认时一并登记新媒体。

## 落地和限制

默认 `rigid` 保留原件之间的高度差，根件离地超过 4 厘米会拒绝。第七个参数 `surface` 仅适用于所有根件均可落地，逐个调整底座高度，台面物品保留相对姿态。足印使用中心、四角和四边中点检查。接触容差 2 毫米，地面起伏容差 2.5 厘米。不能由九点抽查保证任意网格的全部接触。

`findNearby` 只用于空地。默认半径 8 米，上限 16 米。按水平距离由近到远最多检查 945 个位置，外区步距为半径的 1/16，中心四分之一区域加密一倍。结果中的 `distance` 是到点击点的水平位移，`attempts` 是试过的候选位置数。保持原朝向和落地模式。保守避让可见路径、建筑、门前转身区域及保护区，先检支撑，再让至多 8 个候选进入完整临时事务检验。仍须在宿主对结果进行 `stage` 和确认。找不到表示本次有限采样没有合适位置，无法排除采样间隙、桥下及室内的其他摆法。可通过 `AbortSignal` 取消，进行中的一次同步编译需先返回。

`levelSet(miniSite(session.world, manifest), selection)` 用可编辑的整平笔迹处理相邻物件脚下的小落差，连同边缘尺寸见返回计划的 `notes`。将计划传给 `stage(session, plan, manifest)`，在改动后的地面检查承托，再由玩家决定确认或放弃。真实高度以米为单位，笔迹覆盖各底座触及的完整地形格子。地面本来平整时只消除原来的离地偏移。靠近道路、其他物件、地基、台阶或保护范围时会拒绝。室内楼板不适用。

`recommendSets` 通过宿主提供的模型接口，按玩家意图、候选标题和物件名称推荐搭配。由用户选中后再试放。收藏编号、媒体与完整工程不发给该接口。

参考 [Epic 关卡实例](https://dev.epicgames.com/documentation/en-us/unreal-engine/level-instancing-in-unreal-engine) 的重复摆放、就地编辑与拆分，以及 [Holodeck 2.0](https://arxiv.org/abs/2508.05899) 和[公开实现](https://github.com/bzx20/Holodeck2.0) 的空间约束设计。这里的各份副本彼此独立，修改收藏不会联动已放置的物件。
