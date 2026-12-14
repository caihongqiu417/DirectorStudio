# 手臂、松指和落地联动

本机输出根为 `~/Documents/ZaojingReview/CinePhysics-1213/core`。打开 `project/kit-dK0WH4/review/index.html` 先看第 02 至 04 组，或完整解压同级 `review.zip`。第 02 组是隔离播放器采到的四手和道具网格重绘。第 03 和 04 组直接来自工作台的全身正反面及手部近景。

## 从既有作品试拍

1. 在 `studio/director16.html` 中打开 `project/combined/check-16/1.directorpack`。这是已确认的杯子落地版。也可从内置第二镜头先确认“帧间避让 · 退手 11 帧 · 缓出”，再确认“松手后按外形落地”。第一个镜头选“持物避让 · 退手 11 帧 · 缓出”再确认外形落地。
2. 选“交接时稳住肘部，松手时放开手指”，计算预览。对照第 23、24 帧的小臂和第 35 至 41 帧的手指。原版和修改版使用相同摄像机、时段和走位。预览期间不能保存。
3. 确认后点击“另存试拍记录”。工作台打开这个文件可以恢复联动版本。撤销或重做也要预览再确认。重新打开单独的导演作品时恢复未叠加手臂轨道的落地版本。
4. 需要交给宿主时，同时另存导演作品和配套手臂轨道。二者按内容摘要配对，改名不影响对应关系。工作台右侧的新增按钮只在确认联动后出现。**正式播放器尚无自动读取这条附加轨道的通道**。不支持附加轨道的播放器依然可以独立打开导演作品和继续编辑落地关键帧。

## 宿主接线

程序接口以已确认的外形方案为起点，见[外形求解与往返](landing/EDITOR.md)。`take` 可从 `fromPackage` 获取，传入的 `library` 包含对应的实采记录。以下用应用自己的 `confirmPreview` 展示并确认。

```js
import R from '@dimforge/rapier3d-compat'
import {createSession} from '../../index.mjs'
import {choose} from './model.mjs'
import {renderStage} from './landing/runtime.mjs'
import {savePackage,saveArmTrack} from './browser.mjs'

await R.init()
const session=createSession(take)
const draft=session.propose(choose(take,{action:'performance',id:take.native.id}))
const frames=await renderStage(draft.project,R)
if (await confirmPreview(frames)) {
  const approved=session.approve(draft.id)
  const projectBytes=await savePackage(approved,frames)
  const armBytes=await saveArmTrack(approved,frames)
} else session.discard(draft.id)
```

实测宿主在原生交接定位后读取逐帧轨道，手臂使用世界旋转，指骨使用局部旋转。接口和旋转次序见[组合求解](combined/README.md)。原生作品不因叠加手臂轨道改变。已改演员、道具、姿势或交接时间的工程需重新采样和计算，不会自动复用旧的指骨位置。

## 核验范围

本次两件 24 fps 落地作品各实采 52 帧。只更新给方交接附近和松手缓出期间 7 帧的实测肩肘腕链与指骨显示。第 24 帧腕弯分别由 111.15° 降到 85.59°、90.28° 降到 73.02°。第 36 帧最大指面位移由 77.08 降至 5.88 毫米。仍有明显腕弯。手套、手指与道具按最终蒙皮检查，未测衣袖和躯干。两组各 51 个区间的帧间结论按相邻顶点直线移动估算。真实子帧姿态可能不同。

工作台从隔离播放器取得 104 帧、每帧 15 个指骨点，原始坐标为 Unity 世界米，显示时转为右手坐标、Y 向上。验证时每帧检查道具轨、配对摘要、未改画面、撤销重做、单独重开工程和带联动的试拍记录。篡改指骨坐标会阻止替换当前镜头。另见[缓存与轨道回归](roundtrip/README.md)。

实测文件包括 `project/combined/check-16/result.json`、`play-16/report.json`、`audit-jzi488tp/report.json`、`digits-wbcotl59/report.json`。六段工作台实录共 312 帧，均在离线软件浏览器按 1 倍速完整播放，未掉帧。原始表演与视频只保留在本机。

## 复现

在 `MapStudio/physics` 执行。重建需原始实采资料和已有的本机工具。注册脚本读取实测数据，不启动播放器。更换作品必须先走[真实测量](combined/README.md)。重建 HTML 时将输出命名为新文件。

```powershell
$root=Join-Path $HOME 'Documents/ZaojingReview/CinePhysics-1213/core'
$p="$root/project"
$env:TMP=$env:TEMP="$root/tmp"
$env:MAP_DIST="$root/dist"
node --test core/project/combined/layer.test.mjs
$registered=node core/project/performance/register.mjs "$p/landing/library-J2UBns" "$p/combined/digits-wbcotl59"
$lib=$registered[0]
$run="$p/combined/review-"+[guid]::NewGuid().ToString('N')
node core/studio/build.mjs "$lib/0.original.take.json" "$run.html" "$lib/1.original.take.json" "$p/studio-s0jyf9/2.original.take.json" "$p/intervals-DWUOFM/dock.original.take.json" "$root/ensemble02/bench.original.take.json" "$p/motionfit/review-QkodDX/0.original.take.json" "$p/motionfit/review-QkodDX/1.original.take.json"
node core/studio/check-ensemble.mjs "$run.html" $lib $run --performance --video
node core/project/desk/play.mjs $run "$run-play"
$kit=node core/project/kit/build.mjs $root --linked
node core/project/kit/check.mjs $kit[0]
```
