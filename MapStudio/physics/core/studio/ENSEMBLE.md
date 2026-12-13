# 四个镜头的编辑与复核

打开[离线工作台](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/studio/ensemble.html)或先看[正反面原速视频和三段补充对照](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/studio/review04/index.html)。可将[离线包](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/portable-MPmoQ9/CinePhysics.zip)解压至其他目录，打开 `studio/ensemble.html` 与 `movies/index.html`。包内有作者工程、换位和撤销样本、四份浏览器另存的工程、运行源码、CPU 依赖和许可。仅用于本机研发，分发素材前须另核对授权。

## 试拍与复核

切换镜头时将左栏设为原版。不同候选都从最近确认版本计算，放弃不会改变工程。撤销和重做均需再确认。另存的文件包含可继续修改的源轨和系统设置。重开文件后以打开时的内容为原版，历史单独留在原页面。本表的帧号从 0 开始，横移单位用厘米，SDK 用米。

| 作品与动作 | 原版 | 改动后 |
| --- | --- | --- |
| [造境浅滩](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/ensemble02/dock.original.take.json) · 24 fps，124 帧。演员 Z +75 | F13–15 推挡板，最大转角 91.8°。F25–45 拨布 | 挡板未被推动，无碰布。改在 F8–40 碰箱子。两版箱子都在 F7 入水 |
| [罗盘](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/ensemble02/0.original.take.json)与[青釉杯](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/ensemble02/1.original.take.json) · 24 fps，各 52 帧。接收者 Z +20 | 两段均 F3 拿起、F24 换手 | 递出者分别在 F26、F27 松手，接收者 F33 抓空，F38、F39 首次测到撞地冲量 |
| [坐起与触帘](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/ensemble02/bench.original.take.json) · 30 fps，524 帧。演员 X +100 | 240 帧落座，19 帧手撑 | 单独移人从 F69 开始共 240 帧坐空。放弃后改用“带座具走位”，可恢复这 240 帧和手撑 |

- [挂布回落](../placement/mixed/LONG.md)取下沿五个点逐帧和无接触对照比较。最大偏移在 F47 达 439.26 毫米，到末帧回到 1.25 毫米。浅滩是原地图局部加上挡板和挂布的试拍副本。水域和水平底板向 X 正向扩展了 1.91 米，一段道路缺可画的代理。[全帧地形核对](../placement/mixed/terrain/README.md)显示平底与真实坡底最大高差 152.43 毫米，最大承重间隙估计 138.53 毫米。原版只按平底播放。
- [交接源](../director-clip/README.md)保留导演工程的网格和四只手的采样点。新加的[松手接管](../release.mjs)通过 `systems.rigid.releaseBody` 指定一个动态物件和固定布景。作者轨道覆盖到最后一只手放开。用最近两帧的质心和姿态估计离手速度，下一帧起积分。参见 [Rapier 刚体速度](https://rapier.rs/docs/user_guides/javascript/rigid_body_velocity/)。实验按 1 千克、盒形代理和每秒 240 步运行，未测实物质量。[独立三角面检查](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/director-clip/landing-KOc0iz/README.md)使用早一期的两组工程，六个完整帧摘要均与当前两组一致。网格首次触地分别在 F45、F50，末帧低于地面 0.116 与 0.045 毫米。冲量时间不能替代可见触地时间。
- 交接对照显示关节和指节代理，未把专项线的最终蒙皮改动写回。坐起取 CMU 14_31，浅滩行走取仓库 82_08.bvh。绑定需宿主提供演员关节、场景对象、碰撞形状和必要的动作意图。座具一起走位只认声明的支撑关系。未变更产品入口、共享工程或引擎运行时。

## 六个独立对话的交付与联测

| 方向 | 可直接查看的成果 | 进入同一套时间线的内容 |
| --- | --- | --- |
| [场景绑定](../../scene/README.md) | [导演片场青釉杯](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/scene/review-Y6vjJ1/take2.html) | 场景标识、米制坐标、世界姿态、表面和锚点。场景早期报告写于公共时间线建成之前，当前联测见下方 |
| [演员与动作](../../actors/README.md) | [演员工作台](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/actors/production/ActorStudio.html) · [坐起三栏原速片](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/raster2/bench-front01/bench-front.mp4) | 从动捕求支撑、适配凳高和走位。坐空保留原动作并报警，未编排跌落。三栏原版逐帧摘要相等，524 帧[原速复播](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/raster2/bench-front01/playback.json)全部观测 |
| [握持与交接](../../grasp/README.md) | [四手表面修正对照](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/grasp/skin/swept/review-24fps.mp4) · [肩肘腕](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/grasp/skin/swept/arms-24fps.mp4) | 归属、松手和落空事件进入统一镜头。专项的蒙皮修正另存为[可撤销的离线候选](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/grasp/skin/swept/project.json) |
| [刚体与机械](../../rigid/STATUS.md) | [连锁碰撞与柜门](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/rigid/upstream/review/compare.mp4) | 物件碰撞、被动铰链、限位、阻挡、抓握驱动与冲量 |
| [布料与绳索](../../cloth/STATUS.md) | [布绳工作台](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/cloth/v2/workbench.html) | 顶点、关节和物件接触。自碰撞、层间碰撞和双向受力另有专项样本。浅滩布帘没有反推演员 |
| [环境反馈](../../environment/STATUS.md) | [水、草地与材质交互](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/environment/workshop-24fps.mp4) | 足底和道具探针、水面、接触和下一帧的流体作用。其他湿痕、枝叶和机关等案例在环境专项 |

各线共用 [SDK 入口](../../index.mjs)，[六系统联测](../../sdk.test.mjs)覆盖切换后端、同帧数据、回拖、存盘和编辑历史。独立专项界面和大体积测量文件仍在各自目录。离线包内提供统一样例和运行所需源码。

**两个影响采用的限制**

1. [坡面步行候选](../grade/README.md)已用 468 个原始三角面和两种走位在包外与解压后重算。只调整对照骨架，原浅滩动力学继续采用平底。重做走位需要重新取样。
2. [四手蒙皮实测](../../grasp/skin/STATUS.md)的第三版在两段共 104 个作品帧没有检出手与手、手与道具三角面相交。递出者的肘部相对原版最多改动 209.48 和 192.84 毫米。在 306 个帧间采样点中，世界空间插值还会重现原版的 21 个手碰道具相交点，改按持有物局部坐标插值后仍有两个。保留候选供审片，未将它替换为默认表演。

## 接入

从 `MapStudio/physics` 使用 SDK。以下示例传入已经打开的 `cine/take@1` 和宿主选择的演员编号。用 [bindTake](../bind/README.md) 从空场、新地图或外部关节轨创建初始镜头。

```js
import {createTake,createSession} from './index.mjs'
import {reblock} from './core/placement/index.mjs'

export function preview(source,id,zMetres){
  const session=createSession(source)
  const {project,diagnostics}=reblock(source,{id,offset:[0,0,zMetres]})
  const draft=session.propose(project)
  const clip=createTake(draft.project)
  return {diagnostics,at:tick=>clip.at(tick),close:()=>clip.dispose(),
    confirm:()=>session.approve(draft.id),discard:()=>session.discard(draft.id),session}
}
```

[完整演示](../portable/inspect.mjs)使用压缩包目录结构。在解压根目录以 Node 22.16 或更高版本执行 `node inspect.mjs`。源码与缓存均可单用。网页记录最近三个已确认版本的视口缓存。Node [磁盘缓存](../cache/README.md)由宿主选择接入，跨进程重开逐帧对比通过 528 帧、48 次跳读。编辑器可在工作线程重算整段。造境本次 0.85 秒，两段交接各 0.11 秒，联动座具 1.05 秒。这些是本机单次重算耗时，未测试目标引擎实时帧率。

## 证据与复现

- [201 项测试](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/tests/grade-final.txt)全部通过。演员基线使用 `actors/production/release`。前一轮误用更早的 `production` 输出，缺少扫掠和手撑复核字段，记录保留在 `tests/actors-latest.txt`。
- [求解与回拖](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/ensemble02/results.json)每版另取 8 次非顺序读数。[原页面](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/studio/review04/result.json)和[解压后](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/portable-MPmoQ9/browser/result.json)都在离线 Chrome 实测预览、确认、下载、撤销、重做预览、放弃和读回。[仓库外重算](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/portable-MPmoQ9/replay.txt)记录每版完整帧摘要。
- [审片复核](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/portable-MPmoQ9/player/playback.json)在单浏览器关闭网络、GPU 与硬件视频解码后验证六次 1× 自然播放结束，456 帧全部观测，报告丢帧为零。前一版经 JPEG 中转，禁硬解后 26 张关键帧相对 FFmpeg 平均绝对色差为 11.69 / 255。改用无损 RGB 中转和 BT.709 有限范围编码后[复测](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/raster2/movies04b/playback.json)降到 1.06 / 255。该值衡量两种解码的一致性。
- 包内 140 个文件，压缩后 28,436,623 字节。SHA-256 为 `7d96aee65a8d7bddf6ff9444a7eeca5af16ab8e487d81e1e6a7f339dfcd4da27`。

本机从 `MapStudio/physics` 复跑。依赖同[构建说明](README.md)，使用已有 C 盘的浏览器依赖和样本。审片生成器还会检查上级目录的原有总览页。打包命令读取已审的四组 `ensemble02` 与 `studio/ensemble.html`，每次写入新的 `portable-*` 目录。

```powershell
$c="$HOME/Documents/ZaojingReview/CinePhysics-1213/core"
$env:TEMP=$env:TMP="$c/tmp"
$env:MAP_DIST="$c/dist"
$tag=[Guid]::NewGuid().ToString('N')
$o="$c/ensemble-$tag"
$h="$c/studio/$tag.html"
$r="$c/studio/review-$tag"
node core/studio/ensemble.mjs "$o" "$c/director-clip/release-6QMOZX" "$c/placement/mixed/long-f5Cq7s/original.take.json" "$c/bench02/original.take.json"
node core/studio/build.mjs "$o/dock.original.take.json" "$h" "$o/0.original.take.json" "$o/1.original.take.json" "$o/bench.original.take.json"
node core/studio/check-ensemble.mjs "$h" "$o" "$r" --video
node core/screen/movies.mjs "$r" "$c/raster2/bench-front01" "$c/placement/mixed/terrain/view/run-QoidwW"
node core/screen/movies-check.mjs "$r" "$c/raster2/check-$tag"
node core/portable/build.mjs "$c" "$c/studio/review04"
```
