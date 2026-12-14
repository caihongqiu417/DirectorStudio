# 交接前持有修正

独立工作台让导演按原速并排核对原动作和候选，再决定是否另存。只调整递出者仍持有道具时的平移。递出前的双指姿势另见 [双指实采](../fingerhost/README.md)，未写入此轨道。

本机从用户文档里的 `ZaojingReview/CinePhysics-1213/core/project/holdtrack/editor-mM2nGU/index.html` 打开。网页内含两件作品的本地输入和双机位影片，离线使用，不能上传。通过「预览修正」定位最大移动帧，再换机位或逐帧确认。返回检查不会写文件。另存会下载新的作品包。撤销只恢复当前编辑，已下载文件保留。可以用「下载当前版本」取回逐字节原件。重新选择样本会从对应原件开始。

**接入边界**　仅私有测试播放器接上了持有轨。原版播放器忽略该字段，重新保存还可能丢失它。要在产品中使用，需把 [HoldTrack.cs](HoldTrack.cs) 放入 StagePlayback 所在程序集，并采用 [install.py](install.py) 所示的字段、浅拷贝及两处求值接线。采样用 HistoryProbe.cs 不随产品发布。工作台接受有采样凭据的原版和本页下载的副本。原生播放器打包会把演员模型装进副本，SDK 能独立读回这份轨道，但该副本不再具有网页已登记的文件摘要。

## 适配器

```js
import {prepareHold, readTrack} from './core/project/holdtrack/index.mjs'
import {readPack} from './core/project/pack.mjs'

const draft=await prepareHold(sourceBytes,receipt,{plan,scan,states,observed})
const review=draft.preview()
// 宿主先展示原动作、候选、帧号和距离，再在确认回调内执行
async function onConfirmed(currentBytes,shownToken){
  const copy=await draft.commit(currentBytes,{confirm:true,token:shownToken})
  const {doc}=await readPack(copy.bytes)
  const cue=doc.handoffs.find(c=>c.prop===review.prop)
  const track=await readTrack(doc,cue)
  return {copy,track}
}
// await draft.undo(copy.bytes) 恢复原件，await draft.redo(originalBytes) 恢复副本
// await draft.resume(downloadedBytes) 只接收本次原件与本次记录确定生成的副本
```

- sourceBytes 和四项采样文件均为 Uint8Array。receipt 来自独立可信采样记录，包含原件、计划、预测、原生输入、实采核验等摘要。样本组装见 [sample.mjs](sample.mjs)。摘要用于检测错配和损坏，不提供签发人身份认证。
- 作品内 PropHandoff.holdTrack 保存 UTF-8 JSON 的 SHA-256、句点和原文。位置、增量为右手系米制，Y 向上。原生转换镜像 X，旋转 XYZW 的 Y、Z 反号。tick 按作品帧率从零开始，直接寻址，不累计。cast 与 link 是原生工程输入的快照，保留工程坐标，与 keys 中的可移植位姿分开。
- 绑定双方位置、走位、动作、姿势、注视等轨道和交接双方的握点。原生层仅在原始道具世界位姿、尺度、交接、演员和持有状态通过时执行。改动走位、握点或交接时段，保持原动作并提示重采。支持一件道具唯一交接。尚未覆盖换装换模型、改碰撞环境后保持同姿态及多交接叠加，这些操作需要重新采样。
- 浏览器先核对两条母片及其样本排序，再核每个机位与原件、候选、帧率、时长和视频摘要的对应。两件仅为复现实例。换样本要重做采样及母片审阅并更新本地构建清单，不能直接套用示例数据。独立 SDK 无道具名、人物名或题材分支。

## 验收与证据

本轮工作台模拟导演确认，仅生成本地排练副本。前后两版均为 24 fps、52 帧。每件只改 F9 至 F14。两份已编辑作品本来要求故意错过，F24 错过、F36 松手，保留原意。另两份正常交接对照均在 F24 切换到接手演员，保持到 F51。四件来自两条动作的版本，不能视为四种骨架。

|作品|F12 手面原版 → 修正 mm|F12 掌垫 mm|最大道具移动 mm|
|---|---|---|---|
|罗盘|4.50 → 1.40|4.19|3.105|
|青釉杯|5.02 → 1.37|11.97|3.656|

手面可能是手套，不能当成指腹已经夹紧。两机位均为 CPU 网格对照，左侧全身骨架，中间原版，右侧由实采基线重建的平移预览。影片中未写入工程字样指录片时的候选，当前下载状态看工作台下方。未采集最终灯光着色帧。

证据均位于上述 holdtrack 目录。

- `review-C4A5Sh/browser-0NYPEb/report.json` 记录断网软件浏览器的确认、取消、撤销、重做、重开、错片与解码失败拦截。4 段原速共 208 帧，收到全部帧回调，未报告迟帧或丢帧。下载文件与 `fixtures-HmZB29` 排练输入逐字节相同。
- `host-4c36_65q` 保存两份原生另存包、历史、正反向及四手与道具终态。每份 16 个检查点，包括接收者移位 80 mm、握点改动 1 mm、移除、撤销、重做和重开。新增轨道以外的原工程、附件和移交意图保持不变。
- 杯重开后整段与之前原生预览完全一致。罗盘同进程重开的四手顶点存在微小差异，独立启动 `host-p3_k4o_5` 重播该保存包与原生预览逐帧一致。两次采集用每帧摘要验证原生网格，逐顶点复算四手最大差 0.000899 mm，道具差为 0，非几何状态、世界骨架和手指标签一致。超出 0.001 mm 或缺证据时拒绝验收。
- 播放器没有图形设备，单 CPU 工作者。结果用于离线审片，没有测得实时互动性能。四手与道具的帧间结论仅适用于 [线性顶点扫掠](../holdmeasure/README.md)。

## 从 MapStudio/physics 复现

需要现有宿主依赖、构建器 esbuild、FFmpeg 和本机浏览器。原生测试使用已有独立 CPU 测试机、私有源快照与 Python 3.14、NumPy、SciPy。需保留约 1.3 GB 运行余量，独占本次私有采集进程。不会启动或覆盖常用编辑器。

```powershell
$env:HOLD_PROJECT="$HOME/Documents/ZaojingReview/CinePhysics-1213/core/project"
$p=$env:HOLD_PROJECT
$env:TEMP=$env:TMP=$env:MAP_DIST="$p/holdtrack"
$env:HOLD_REVIEW='review-C4A5Sh'
$env:HOLD_HOST='host-4c36_65q'
node --test core/project/holdtrack/holdtrack.test.mjs
python -B core/project/holdtrack/play.py verify host-4c36_65q host-4c36_65q host-p3_k4o_5
# 新建一轮，第二行输出的 review 目录名交给最后一行
$editor=node core/project/holdtrack/build.mjs $p
$r=node core/project/holdtrack/check.mjs $editor
python -B core/project/holdtrack/play.py (Split-Path -Leaf $r[0]) play-2552dxtt
```

verify 的第一个参数是主采集。其后每对参数依次是同进程重开记录和另启进程重播记录。主采集已包含重开网格，所以可将本次主目录重复传入。运行输出、影片、作品和模型全部留在本机。
