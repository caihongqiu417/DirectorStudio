# 造境 · 草图搭建

## 屋顶、楼梯与旧工程续搭

[三段实录中的九个视口画面](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/run-1797178689223/buildings.jpg) · [高穹顶工程的楼梯复测](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/run-1797179142878/stair-check.json)

[启动独立窗口](start.cmd) · [144 秒原速录屏](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/run-1797178689223/walk.mp4) · [视口六格](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/run-1797178689223/gallery.jpg) · [高穹顶加层实录](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/run-1797179142878/walk.mp4) · [回归汇总](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/checks-1797179036413/summary.json)

双击 start.cmd。打开以下任一工程，先确认打开，再点选墙或顶。用「背面」检查另一侧，「看全」按当前角度把选中建筑放进视口。没有选中时会显示全部。预览能看原版，确认后才写入当前工程，可撤销、重做、另存副本。主工作台和引擎工程保持原样。

| 想检查什么 | 可修改副本 |
| --- | --- |
| 同一轮廓切换两种楼梯 | [直梯](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/run-1797178689223/straight.zaojing) · [折返梯](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/run-1797178689223/turn.zaojing) · [撤销后](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/run-1797178689223/undo-straight.zaojing) · [重做后](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/run-1797178689223/redo-turn.zaojing) |
| 打开旧合院，两翼分别配梯 | [原版](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/run-1797175200757/combined.zaojing) · [带楼梯](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/run-1797178689223/two.zaojing) |
| 从门外经两段楼梯走到三层 | [三层](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/run-1797178689223/third.zaojing) · [三层回看](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/run-1797178689223/s20-up-return.jpg) |
| 深凹形分成几座尖顶 | [三尖顶](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/run-1797178689223/spires.zaojing) · [六种轮廓背面](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/curve/spires-back.jpg) |
| 曲面留院和挑空 | [单院](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/run-1797178689223/open-court.zaojing) · [双院](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/court/courts-dome.zaojing) · [双院加层](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/court/courts-spire-mirror-raised.zaojing) · [室内外视图](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/court/court-curved-views.jpg) |
| 在椭圆高穹顶上加尖顶，避免压住上层屋檐 | [工程](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/run-1797179142878/ridge.zaojing) · [低一格时的提示](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/run-1797179142878/r03-reject.jpg) · [背面看全](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/run-1797179142878/r05-spire.jpg) |

### 画上层和走楼梯

1. 从空白画外圈，选有门的墙，点「搭上层」再围一圈。也可以在已有上层内继续画。选中某一块可换层顶、改高度、选直梯或折返梯，按「换位置」比较其他可行布局。单独查看楼梯时临时隐藏周围楼板和墙。
2. 点「从门外上楼」或「原路下楼」试走，抵达后镜头原地回看。无外门时只验证从梯口出发的路线。点「在上层走动」，W A S D 移动，按方向键或拖动转头，Esc 退出。上层入口和手动走动也可用于未确认的预览。
3. 旧存档中没有 stairs 的上层保持实心。选中相应一行，将「实心白模」改为「自动」。嵌套加层要从下往上配梯。楼梯两端所在层均需至少 2.05 米高。自动放不下时新画部分会提示并预览为实心，手动指定的楼梯无法安放时保留上次有效预览。压住楼梯的新增障碍也会拒绝。
4. 新画上层先用 4.2 米，测完与下层各面交界处的最高点，若被挡就按 0.1 米向上建议够用的高度。只在初次预览时建议。已有层或用户指定高度有冲突时会提示。高穹顶实录里 6.7 米通过，降为 6.6 米提示冲突，仍可比较原版、改顶并保存。

[stairs.ts](stairs.ts) 按楼层边界、门口、梯井和院墙选位，梯段名义宽度为 0.88、0.96 或 1.10 米，踏面进深为 0.22、0.24 或 0.27 米，单步高度至多 0.23 米。楼板按梯井轮廓裁切，踏步和平台直接参与碰撞。[floor-path.ts](floor-path.ts) 在门口和梯段之间找路，[stair-walk.ts](stair-walk.ts) 用 SDK walk 对路径按最长 0.105 米一步双向复核，眼高 1.6 米，只平滑镜头。[floor-index.ts](floor-index.ts) 将局部棱柱划进 2 米方格，保留原有查询和重叠顺序。参考 [Recast 的角色高度、半径与最大跨步参数](https://recastnav.com/structrcConfig.html) 和 [Epic 关于导航与可通行区域的说明](https://dev.epicgames.com/documentation/en-us/unreal-engine/overview-of-the-navigation-system-in-unreal-engine)。本地角色高 1.75 米、半径 0.28 米、SDK 最大跨步 0.48 米。这里验证的是游戏角色在白模中的通行。

自动搜索只试有限方向、偏移和三组踏步尺寸，无法保证找到每个可行布局。没有自动分房、窗户、旋转楼梯或跨独立建筑的连廊。地形有高差时要另查墙脚和入口。所有数据来自 CPU 或 SwiftShader。本原型没有运行神经模型。

### 回归结果与复现

- [录屏日志](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/run-1797178689223/report.json) 记录 2,322 次画面更新，[成片](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/run-1797178689223/video.json) 143.92 秒，1440 × 900，按原时间戳编码为每秒 24 帧，实际视口帧率有波动。[整段抽帧](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/run-1797178689223/contact.jpg) · [折返平台](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/run-1797178689223/stairs.jpg) · [高屋脊对照](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/run-1797179142878/contact.jpg)。键鼠通过 Playwright 操作独立 Chrome 视口，实际按 W 向下走并检查脚下高度。第二段补测加入「看全」后的取景。
- [走楼梯](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/checks-1797179036413/projects/stair-check.json) 13 组布局各测原位、镜像旋转换位、镜像旋转并放大 6%。39 例、51 段楼梯、102 次上下楼，9,486 个脚下样点与原 SDK 逐点重放一致，最低净空 2.2 米。另对八份重开副本复测 16 次，最低净空 2.1 米。两组共 3,044 条上行射线检查脚下可见踏步或楼板，最大高度差小于 0.00001 米。[重开与编辑](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/checks-1797179036413/roundtrip.json) 的八份副本共 10 处门，均可再改高、撤销和重做。
- [曲面](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/checks-1797179036413/curve.json) 48 组通过，11,252 个屋内样点命中，3,088 个屋外样点没有溢出。原来四例无法覆盖的深凹形已通过。[挑空与多尖顶](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/checks-1797179036413/open.json) 60 组、7,636 个内外射线样点、2,640 次斜射检查，另做 300 次微扰、改起点、反向和旋转检查。U 形、H 形和梳齿形的尖顶数量稳定为 3、3、4。
- [带院曲面](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/checks-1797179036413/court-curves.json) 四种曲面共 48 组，1,416 个院内样点露天、20,300 个室内样点有屋面、120 次过门。6,948 处下表面与净空查询的最大高度误差小于 0.000001 米。[梯井裁切](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/checks-1797179036413/access.json) 七种顶型共 14 组、28 处梯井，另测切边重合、正负一微米和正负两毫米。
- [旧轮廓复测](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/checks-1797179036413/ranges.json) 66 组、标准建筑 42 组及既有工程内存副本 9 组通过。不同测试集有重复输入，不能相加当作独立建筑数量。

在 MapStudio 目录运行 `node experiments/sketch-blocks/regress.mjs`。脚本只在当前用户的 Documents/ZaojingReview/SketchBlocks-1213 下新建 checks-时间戳 目录。默认复制最新完整楼梯录屏的八份副本复测，缺少实录时会注明跳过重开。加 `--record` 先录制新流程，录制还需要上表中旧版合院、Chrome、ffmpeg 和本仓库已有依赖。独立窗口使用本机 48235 端口，已有服务保持运行。下列命令可分别重录并检查各步骤。

```powershell
$base = Join-Path $env:USERPROFILE 'Documents/ZaojingReview/SketchBlocks-1213'
$env:TEMP = $env:TMP = Join-Path $base 'tmp'
$env:MAP_DIST = Join-Path $base 'dist'
$exp = 'experiments/sketch-blocks'
node "$exp/play.mjs" --stairs
$run = (Get-ChildItem $base -Directory -Filter 'run-*' | Sort-Object Name -Descending | Select-Object -First 1).FullName
node "$exp/tour-sheet.mjs" $run
node --import tsx "$exp/stair-check.mjs" $run
node --import tsx "$exp/roundtrip.ts" $run
node "$exp/play.mjs" --ridge
```

## 内院、叠层与曲面

[启动独立原型](start.cmd) · [86 秒实录](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/run-1797175200757/walk.mp4) · [视口六格](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/run-1797175200757/gallery.jpg) · [同一笔迹三种方案](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/run-1797175200757/choices.jpg) · [带内院的两座上层](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/run-1797175200757/combined.zaojing) · [重画右侧后](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/run-1797175200757/redrawn.zaojing) · [双院与上层](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/court/courts-raised.zaojing) · [穹顶](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/run-1797175200757/dome.zaojing) · [连拱](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/run-1797175200757/arches.zaojing)

双击 start.cmd 进入独立窗口，旧服务和公共工作台保持原样。点「打开工程」可读上面的 .zaojing 副本。工程打开、修改和撤销都先预览，点「确认采用」才替换当前状态，另存留副本。

1. 在空地画闭合外圈，松手后继续在里面画一圈。同一组线可以切换「留内院」「向上加盖」「平顶留院」。内外圈顺序可换，断笔可以组成其中一圈。互不相连的两栋房子请分别确认。
2. 旧工程先点选闭合装配墙或屋面。用「画内院」或「搭上层」在俯视图画出边界。各院和上层可重画或移除。点一行上层，单独调加高米数和顶型。重画和移除会重新按包含关系判断承载层，采用前请检查高度。上层可以并排、共边、错开、完整套叠，部分重叠会拒绝。默认加高 4.2 米，新画的上层会按实际屋脊调高并提示。可调 0.6 至 40 米，带楼梯还需要满足下文的净空和层高。
3. 「掀顶查看」保留内外墙、楼板、楼梯和门框。每道门均可单独试走。带梯上层能从楼下进入，未配梯的部分保留实心白模。单层空心墙可点「挑空看屋顶」，从屋内抬头看顶面。
4. 单圈墙可选多坡、双坡、平顶、穹顶、拱顶、弧檐或尖顶。深凹形可能转为连拱穹面、多峰弧檐，页面给出提示。一个顶点无法覆盖深凹轮廓时会拆成多座尖顶。曲面用有厚度的平板近似，在本视口平滑相邻上表面法线，近看或在其他宿主中仍可能看到接缝。曲面的角度控制起拱，尖顶另有增高系数。现有 SDK building 可用自身的多坡、双坡、平顶、弧檐、尖顶、露台和无顶。
5. 有内院或上层时，底层也可选上述七种顶型。每院有一道自动选位的门。内院和外墙或另一座院墙的净距须大于 0.65 米，还需给人和门口留够空间。外墙加院墙合计最多 96 条边，最多 12 座内院和 12 块上层。内院可并列，暂不支持院中套院、屋面天窗、任意外部网格自动拆解，或对多栋已有楼自动布尔拼接。
6. 过尖的转角经 [bevel.ts](bevel.ts) 在装配前加短斜边，收进距离随角度和墙厚变化。画新墙时遇到窄口，出檐从 0.38 米按 2 厘米递减到能放下为止。页面会提示轮廓修正或缩短出檐。手动指定尺寸时，若无法容纳则提示调整。参考 [Clipper2 的斜接限长](https://www.angusj.com/clipper2/Docs/Units/Clipper.Offset/Classes/ClipperOffset/Properties/MiterLimit.htm) 和 [CGAL 的带孔多边形偏移](https://doc.cgal.org/latest/Straight_skeleton_2/index.html)。没有新增运行依赖。

### 最小接线

在 MapStudio 下使用下列相对导入。笔迹为世界 XZ 米，传给 suggest 的第三个参数是每个屏幕像素对应的地面米数。预览和保存使用同一份 Desk。

```ts
import {blank, type XZ} from './sdk/index.js'
import {Desk, suggest, cover, inset} from './experiments/sketch-blocks/blocks.js'
import {roofOf} from './experiments/sketch-blocks/roof.js'
import {stairTrips} from './experiments/sketch-blocks/stair-walk.js'
import {fitNewStorey} from './experiments/sketch-blocks/mass.js'

const d = new Desk(blank())
const outer: XZ[] = [[-8,6],[8,6],[8,-6],[-8,-6],[-8,6]]
const inner: XZ[] = [[-3,2.6],[3,2.6],[3,-2.6],[-3,-2.6],[-3,2.6]]
const options = suggest(d.original.site, [outer, inner], .02).options
const preview = d.stage(options.find(o => o.roof?.holes)!) // 左右比较 original 与 preview
function acceptCourt() { d.session.approve(preview.id) } // 只绑定用户确认
function addStorey(line: XZ[]) { // 在确认内院后调用
  const r = d.book.recipes[0]
  const roof = roofOf(d.original.site.world, r.id)!
  const {points} = inset(r, line) // 从世界坐标转到本地
  const layers = roof.masses ?? []
  const {height,value} = fitNewStorey(layers.length+1,4.2,h =>
    d.stage(cover(r, {...roof, openCeiling:undefined, masses:[
      ...layers, {points,height:h,kind:'gable',stairs:'auto'}
    ]})))
  const routes = stairTrips(d.preview.site,r) // up、down 为世界 XYZ 米
  return {height, routes, preview:value, confirm:()=>d.session.approve(value.id)}
}
// 确认内院后调用 addStorey([[4,-4],[7,-4],[7,4],[4,4],[4,-4]])。
// 实测此例双向各 124 个点。确认时再调用返回的 confirm()。
```

holes 和 masses[].points 存装配本地 XZ，不重复末点。曲面由 [curve.ts](curve.ts) 生成，内院由 [court.ts](court.ts) 分片、收边和留门，[mass.ts](mass.ts) 沿上层边界裁去下方被覆盖的坡面与接缝。生成件仍是标准 shape。短参数只写顶板，长参数按 220 个字符分片到顶板、楼板和屋面 note，按序号重组，兼容原先单条记录。用 roofOf 读取整套参数后修改，直接传 standard 会替换原结构。确认后用 d.book.save() 获取 world 与 manifest，保留 assemblies.json。院墙、上层墙和护栏在 loose 中保留碰撞，踏步、平台和楼板为 walkable，其他顶面为 overhead。内外门均通过 checkDoors 检查，保留原有锁定规则。

### 早期实录和交叉验证

- Chrome SwiftShader 本地运行，[原速录制](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/run-1797175200757/report.json) 收到 1,006 次画面更新，按时间戳保留停顿。[视频](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/run-1797175200757/video.json) 长 86.21 秒，1440 × 900，编码 24 帧/秒，运行帧率会波动。[抽帧复看](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/run-1797175200757/contact.jpg) · [过门](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/run-1797175200757/door.jpg) · [重开复测](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/run-1797175200757/roundtrip.json)。15 个 UI 副本均能改层高、撤销、重做，检查 19 处门。院墙锁定后可改独立上层，故意侵入内院会拒绝且保留上次有效预览。三跨凹轮廓按 12 个起点重算均为 11 块坡面。
- [旧样本复跑](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/ranges-now.json)。11 种轮廓、2 种方位和比例、3 种顶型共 66 组通过实际屋面射线和门洞检查。其中 6 组缩短出檐，尖角三角形与锯齿形会增加短斜边。交换内外圈顺序和镜像后 12 次候选预览通过。7 种标准结构的一层和五层切换三种基础顶共 42 组，柱廊和残垣不测开门。另从 workshop 只读三份同源工程，验证锁定拒绝后仅在内存副本解锁，完成 9 组换顶。
- [内院](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/court/court-check.json) 30 组通过，2,628 个院内样点无遮挡，33,003 个室内点屋面覆盖，72 次过门检查。[双院和镜像](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/court/court-flow.json) 四份存档，16 条外门至两院往返路线重放通过。[实景视口](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/court/court-views.jpg)
- [组合](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/mass/mass-check.json) 30 组加层和 6 组合院通过，13,548 个基础组样点中有 3,870 个在上层内部，均没有多余低坡面。另查 168 个合院样点均露天。[240 组随机轮廓](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/mass/random.json) 只检查建模。[九格图](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/mass/mass-court.jpg)
- 早期压力测试中，单峰无法覆盖的四例深凹轮廓已纳入多尖顶回归。[早期压力记录](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/curve/stress.json) · [改动后](C:/Users/26349/Documents/ZaojingReview/SketchBlocks-1213/curve/stress-final.json)。绕开草图修角直接调用几何模块时，162 次中 144 次按原出檐生成，另 12 次需要缩短出檐，6 次过尖墙角仍须先修角。离散检查无法证明每条接缝完全密合。

```powershell
Set-Location -LiteralPath D:\Cdev\DirectorStudio\MapStudio
$base = 'C:\Users\26349\Documents\ZaojingReview\SketchBlocks-1213'
$env:TEMP = $env:TMP = Join-Path $base 'tmp'
$env:MAP_DIST = Join-Path $base 'dist'
$exp = 'experiments/sketch-blocks'
$test = Join-Path $base ('test-' + (Get-Date -Format yyyyMMdd-HHmmss))
New-Item -ItemType Directory -Force -Path $env:TEMP,$test | Out-Null
node --import tsx "$exp/range-check.mjs"
node --import tsx "$exp/curve-check.ts" > "$test/curve.json"
node --import tsx "$exp/court-check.ts" $test
node --import tsx "$exp/court-flow.ts" $test
node --import tsx "$exp/mass-check.ts" $test > "$test/mass.json"
node "$exp/play.mjs" --advanced
$run = (Get-ChildItem $base -Directory -Filter 'run-*' | Sort-Object Name -Descending | Select-Object -First 1).FullName
node --import tsx "$exp/roundtrip.ts" $run
node "$exp/tour-sheet.mjs" $run
```

## 早期屋顶版与对照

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

[pitches.ts](pitches.ts) 对凹多边形分三角，裁剪分坡平面，再消掉共面内边。多坡使用有限檐边的分段线性距离，凹角采用邻坡相交，双坡沿最长檐边布置屋脊。[roof.ts](roof.ts) 把面投回有厚度的局部棱柱。参考 [CGAL 多边形偏移与直骨架](https://doc.cgal.org/5.6.2/Straight_skeleton_2/index.html)、[Houdini Poly Expand 2D](https://www.sidefx.com/docs/houdini/nodes/sop/polyexpand2d) 和 [开源直骨架实现](https://github.com/StrandedKitty/straight-skeleton)。本实验采用独立的平面裁剪算法，没加入第三方依赖。对极端凹轮廓不保证与精确直骨架一致。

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

- 最多 32 笔、8192 个输入点，简化后每圈最多 128 个角。支持相套闭环，分叉路网或多栋拆分尚未处理。多端点密集时采用贪心拼接，形状特别尖或太挤会被装配器拒绝。单张未知相机照片不能直接反推三维。斜视使用本视口真实相机与地面或墙面，掠射角需换位。
- 任意划门只适用于可编辑的装配墙，每源边一个口。独立 shape 和 building 可调高度，已有标准建筑沿用其自身门洞规则。续画只应用于保留配方的装配。墙脚随首点定高，起伏地形需检查悬空与埋地。道具仅以简化体显示，未替换作品资源。门前后短程校验不能证明全图可达，也未执行所有新旧实体间的布尔碰撞处理。
- 预览以单项操作为单位，数据仍是标准 .zaojing。手绘原始采样、当前机位、撤销栈不随副本保存，续改依据为已拟合轮廓、边键和子件。未做硬件 GPU、引擎宿主、实景材质或神经增强评估。
