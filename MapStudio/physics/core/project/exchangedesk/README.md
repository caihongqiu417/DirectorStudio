# 导演片场交接试拍页

本机入口为 ZaojingReview/CinePhysics-1213/core/project/exchangedesk/editor-afvPyT/index.html。用桌面 Chrome 或 Edge 直接打开。页面自带两件作品和八支正反面原速片，离线工作。页头可打开衣料试拍和此前的编辑入口，页脚另有三组坡地推箱的正反面比较。关联入口需要保留本机目录结构。

## 给导演

1. 选择罗盘或青釉杯，左列原动作，右列试拍。上排看全身骨架，下排看手套、手指和物件。影片由实际播放器读回后离线制作，不能自由转动摄影机。
2. 点播放按每秒 24 帧看完，再切反面。用半速、循环、左右键或时间条查看原作的相交帧。按下两种方案按钮可以停在同一个作品帧比较。初始显示“避让并退手”，没有改动原作。
3. 在 F24 看道具换手和两手到物件的距离。在罗盘 F28、杯 F29 至 F30 比较“避让并退手”和“双臂避让”。前者进一步把递出手移开，后者保留上一版退手。在 F30 前后看肘腕变化。
4. 预览另存后可以取消。点击确认才会下载独立的 directorpack。用“重开本地作品”重新载入已知的原件或下载副本。每个方案独立撤销和重做，撤销时确认另存与原作逐字节一致的副本，不删除已下载的文件。
5. 新动作需要 [双臂修正适配器](../exchange/README.md)。这轮只在项目的私有播放器副本里实际验证。共用版可能忽略修正或在重存时丢失轨道。当前两件工程沿用原作品的本地资源引用，不是自带全部素材的发行包。改了演员或道具的作品需重新采样。

## 接入

```js
import {prepare} from './data.mjs'
import {prepareReview} from '../exchange/review.mjs'
const [item] = await prepare(projectEvidenceRoot, 'both')
const unpack = s => Uint8Array.from(Buffer.from(s,'base64'))
const state = await prepareReview({
  original:unpack(item.original),
  candidate:unpack(item.candidate),
  evidence:item.evidence
}, item.seal)
const preview = state.preview()
// 用户明确同意后，用当前工程字节复核
const bytes = state.commit(currentBytes, {...preview,confirm:true})
```

data.mjs 管理已核对的本机资料清单。适配新作品时替换采样、审核与影片的绑定，重新生成页面。材质表在这批资料中经人工核对，两手都只有手套与指部皮肤两类，取同一材质对道具全部分件的最近距离。只在这批摘要完全吻合的 F24 展示指部数值。若新扫描的材料划分不同，先核对分组再提供相应适配。轨迹求解和回放不依赖这些展示标签。

## 本机复核

从 MapStudio/physics 执行，$root 为资料的 core 目录。构建和浏览器验收使用工作台已有的 esbuild、playwright-core 和本机浏览器。核对封存的结果只需要 SDK 依赖。

```powershell
$p = "$root/project"
$tool = 'core/project/exchangedesk'
$id = 'editor-afvPyT'
$hash = '6c16bb0c16e89ff9e1d509a13bd3b714b1990da5b477d32979464b4d0ff09ee3'
node "$tool/verify.mjs" $p $id $hash
node "$tool/check.mjs" $p $id $hash
node "$tool/build.mjs" $p
```

重新构建每次产生新的目录，复核时使用输出的目录名和页面摘要。页面含本地作品、影片和逐帧数据，仅留在审片机。文件摘要用于发现误用或改动，不能替代可信签发。

|核对项|本机记录|
|---|---|
|整页|exchangedesk/editor-afvPyT/check-qUsaaw/report.json，断网浏览器，八次原速播放到片尾，零浏览器报告丢帧，零联网请求，四种选择共十二次下载逐字节匹配。另测取消、切版本、错作品、反面、半速、循环开关、逐帧与窄屏|
|第二版|exchange/host-ul1osfbh、exchangecheck/series-1v8bexp_/film-thpdtl0n|
|第三版|exchange/host-h1j4nwdn、exchangecheck/series-k_rxxh_p/film-bjbt0ch0，watch-HBJiT4 记录独立原速播放四片共 208 帧回调，无丢帧或超一帧迟帧|
|手套和指部测量|palmcheck/surface-0159fcbdcc/checked-rr7h3nuc/summary.json。第三版两件 F19 至 F31 共 6448 个整帧、5952 个帧间材料组合，与整手复核一致|
|退手第 25 帧起|farewell/native-5f2a7l4g。第三版罗盘、杯的递出手离物件整帧最近 2.100 和 1.582 毫米。顶点线性插值仍有 F30.375、F31.5 和 F30.875 临近。杯 F30 的肘位置二阶差分峰值比第二版增大 0.92%|

浏览器的 totalVideoFrames 包括加载和跳帧解码，完整帧数以单独原速播放记录为准。间隙与掌垫分开测量。没有检出交叉也不代表手指能夹紧、传力或承担重物。袖口不在可单独识别的网格组内。仍需核查较大的折腕和相对前臂的单步转角。不同演员骨架需要新的实采验证。
