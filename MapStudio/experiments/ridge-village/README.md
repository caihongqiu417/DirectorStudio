# 雁回岭 · 秋驿

这是一份独立的造境作品和复现实验。工程根目录为 `C:/Users/26349/Documents/ZaojingReview/RidgeVillage-1213/`。双击 [本地导览](file:///C:/Users/26349/Documents/ZaojingReview/RidgeVillage-1213/index.html) 可看片、换机位、拖动正午与晚照的分界、查看实测路线。四个主文件是 `scene.zaojing`、`cover.jpg`、`play.mp4`、`index.html`。导览引用同目录的图片和报告，复制到别处时应一起保留 `views/`、`ui/`、`movie/track.json`、`checks.json`、`sources.json` 和 `process.jpg`。

## 主线最小接法

公共工作台保留现有入口。直接用文件选择器「打开工程」选 `scene.zaojing`。先核对预览，再点「确认修改」。作品随包附四个原创静态 GLB，需使用带 `data/` 公共库和树木、花草渲染器的造境客户端。只分发工程时无需带本实验的构建目录。打开后在「环境 → 视角」中选「山道 · 入村」，点「走进去」，WASD 移动，拖动环视，Esc 退出。原始编辑区 320 × 320 米，原点居中，右手系 Y 向上，路点是 X/Z 米，旋转角为度。

如果接入现成的 React 工作台，直接把用户选择的 File 传给现有 `workspace.open(file)`。工作台接管预览、放弃和确认。不要从 UI 调用 `fixture`。若宿主只需直接读出工程渲染，以下是浏览器端最小调用。

```ts
import {openProject} from '../../app/files.js'
import {compile} from '../../sdk/compiler.js'
const {world,media} = await openProject(file)
const site = compile(world)
await viewport.show(world,media)
viewport.look(world.cameras.at(-1)!.view)
```

如果宿主需要从零分阶段生成，使用以下接口。每次选择一个阶段，只在上一个预览已经处理后再打开下一步。媒体映射只在试作会话中持有，保存时 `saveProject` 仅打包已确认世界引用的附件。

```ts
import {blank} from '../../sdk/model.js'
import {Session} from '../../sdk/session.js'
import {saveProject} from '../../app/files.js'
import {village,seed} from './content.js'
import {assets} from './assets.js'

const kit = await assets()
const session = new Session(blank('试作',seed))
const stages = village(kit.items)
function preview(index:number) {
  const step = stages[index]
  return session.propose(step.ops,step.label)
}
const p = preview(0)
const original = () => viewport.show(session.world,kit.media)
const candidate = () => viewport.show(p.world,kit.media)
await candidate()
const confirm = () => session.approve(p.id)
const cancel = () => session.discard(p.id)
const undoPreview = () => session.undo()
const save = () => saveProject(session.world,kit.media)
```

将 `original` 与 `candidate` 绑定到对照控件。将 `confirm` 与 `cancel` 绑定到本次预览的按钮。撤销和重做返回各自的提案，要用新的提案编号确认。旧工程使用原文件的世界与媒体，不要把整套样例操作追加到用户地图。不同题材可单独复用 `Recipe`、`follow`、`checkLine`、`MeshBuilder`。已有工程先检查编号、地形和锁。

## 分工和证据

- `content.ts` 保存聚落内容、机位、道路、山势和上游 sky 参数。没有更改工作台、公共 SDK 或渲染器。相邻两段路面在交叉处保留厘米级的铺装高差，数据和行走共用同一高度。实际日照方位为 −49°，时刻 16.67 小时，雾气 0.19，风 0.82，均可编辑。
- `assets.ts` 保存针叶树、幡和挑檐的造型，`needles.ts` 生成枝条透明纹理，`mesh.ts` 把顶点、法线、颜色和可选贴图打包成 GLB。已嵌入媒体按 SHA-256 校验。公共素材出处、作者、许可和哈希在 `sources.json`。导览用实拍视口，未调用外部模型、图像生成或神经增强。
- `recipe.ts` 只组装 SDK 操作、推进路线与比较脚下位置。测试专用 `fixture` 在隔离的空工程内由脚本逐步提案并批准，便于复拍。不会修改用户当前会话。实际编辑操作与脚本建造分别留证。
- `capture.ts` 通过公共 `saveProject / openProject` 往返后，调用 `Viewport.renderAt`。同一机位、同一时钟的 `views/step0.jpg` 至 `step5.jpg` 和 `clay.jpg` 来自空工程、地形、建筑、门楼、植被及最终光照。导览和 `process.jpg` 选用其中六帧。1 秒与 2 秒固定机位见 `views/wind1.jpg`、`wind2.jpg`。塔内和穿堂反看见 `tower-inside.jpg`、`through.jpg`。天空、雾和主光来自工程字段。
- `movie.mjs` 用 SDK 碰撞步行，每帧沿道路推进 0.1125 米，视高 1.67 米，镜头有轻微的横街转视。1152 × 648 逐帧缓存缩至 960 × 540，H.264，24 帧/秒，11 秒，264 帧。没有插帧、改变时间比例或生成中间画面。CPU 为 Ryzen 9 8945HX，Chrome ANGLE SwiftShader。最终采样约 753.48 秒，平均 0.35 帧/秒，含读回、JPEG 与写盘，未含首载与编码。为降低开销，影片使用首帧阴影贴图和单采样，草木风动仍逐帧计算，细枝、窗格可能产生锯齿，动态投影不会同步。封面与多机位图用原生阴影与抗锯齿。逐帧数据见 `movie/track.json`，影片实录只覆盖入村的 29.59 米。未做 GPU 性能测试、RenderDoc 抓帧或像素历史分析。
- `ui.mjs` 以单个独立软件浏览器自动操作原版工作台。空白、打开、确认、预览 0.71 雾气、对照 0.19 原版、确认、另存、撤销预览、确认撤销、另存与刷新。检查 `ui/fog.zaojing` 只改变雾气，`ui/restored.zaojing` 还原完整世界。实拍在 `ui/`。均为 Playwright 自动化操作，未声称由人手动搭建。工作台运行速度受 CPU 限制。
- `verify.ts` 读取最终压缩包、校验所有自带媒体、逐帧重算步行碰撞，输出 `checks.json`。独立从源码重建时，Node 与 Chrome 三角函数在 27 个多边形坐标上最大相差 1.43 × 10⁻¹⁴ 米。重建比较仅在轮廓点允许 10⁻¹² 米误差。工程打开与另存比较要求世界字段完全一致。
- `publish.ts` 从真实道路中心线、视口相机和轨迹投影导览图。白色是影片区间，其他线是道路。超出取景的路段会被裁切。它还核对实际媒体、回放时长、手机横向溢出和页面错误。结果在 `release.json`。

## 检验与限制

`measure.mjs` 解码实际截图，输出 `appearance.json`。将雾气从 0.19 提到 0.71 后，北峰塔区域 8 位灰度的第 95 与第 5 百分位差从 93 降到 39，门匾上方瓦檐从 126 降到 90。成品保留薄雾以便辨向。正午改到晚照时，门楼区域灰度中位数从 60 提升至 74。入村固定镜头相隔一秒，左下草丛区域中 34.70% 的像素灰度变化超过 8 级，匾心和远天对照区均为 0%。取样来自 JPEG 截图，数值表示画面变化，不能换算为照度或实际风速。矩形只存在于验收脚本。

五条中心线合计 484.18 米。行人半径 0.28 米，净高 1.75 米。以不超过 0.12 米的水平步距正反走完。另从南端连续走到塔心再折返，单程 256.76 米，包含横向 0.34 米的支路接点和门内段。15 栋正门均从门廊外走入 1.24 米再退出。测试仅证明这些走线与当前碰撞体可通行。尚无上层通行、全图寻路、车辆测试，房间内陈设较少。门楼为独立部件，整组移位需多选。山间松林用静态简化枝叶和树干半径，近看仍有片状感。近处枫树、桦树、草和花由公共渲染器随风摆动。地面纹理在远处可见重复。

首版的枫树挡路，登塔道偏向门侧，反向机位撞进窗前。随后调整了路树、曲线、机位、光向、山岩和疏密。扩测发现塔脚山岩的碰撞体穿过室内、客舍水罐挡门。已移开、重测 15 栋入口并重拍。先前版本仅供排查，`draft*/`、`stages/`、`walk/`、`editor/` 都不用于最终验收。

测试中把茶桌沿 X 移动 0.52 米，三件茶具跟随，再放弃提案。用本作品和只读的 `pattern-ui03/garden.zaojing` 分别新增路障，验证阻断、放弃、过期编号拒绝、确认、撤销、重做。另用厂区弯道的镜像和两种尺度复测。已有工程未写回。这些是小样本验证，不足以证明能自动生成任意类型的游戏地图。

## 复现

下列命令在 MapStudio 根目录执行。沿用项目现有 Node 24、tsx、esbuild、Playwright Core、Chrome、FFmpeg 和 FFprobe，不安装全局依赖。可通过 ZAOJING_BROWSER 指定本机 Chromium 可执行文件。各阶段串行，独占 127.0.0.1 的 48243 端口，每次单独启动并关闭临时环回服务器，不重启公共服务。重跑创建新目录，避免覆盖交付。

```powershell
Set-Location -LiteralPath 'D:\Cdev\DirectorStudio\MapStudio'
$root = 'C:\Users\26349\Documents\ZaojingReview\RidgeVillage-1213'
$env:RIDGE_OUT = Join-Path $root ('replay-' + (Get-Date -Format yyyyMMdd-HHmmss))
$env:RIDGE_REFERENCE = Join-Path (Split-Path $root) 'pattern-ui03\garden.zaojing'
$env:TEMP = Join-Path $env:RIDGE_OUT temp
$env:TMP = $env:TEMP
$env:MAP_DIST = Join-Path $env:RIDGE_OUT dist
$env:TSX_DISABLE_CACHE = '1'
New-Item -ItemType Directory -Path $env:TEMP, $env:MAP_DIST
$exp = 'experiments/ridge-village'
node "$exp/run.mjs" steps views 1600 '11,6,8,14,3,7,2,5,9,0,1'
Copy-Item -LiteralPath "$env:RIDGE_OUT/views/scene.zaojing" -Destination $env:RIDGE_OUT
Copy-Item -LiteralPath "$env:RIDGE_OUT/views/step5.jpg" -Destination "$env:RIDGE_OUT/cover.jpg"
node "$exp/run.mjs" play movie 1152
node --import tsx "$exp/verify.ts"
node "$exp/run.mjs" ui ui 1184
node "$exp/measure.mjs"
node --import tsx "$exp/publish.ts"
node node_modules/typescript/bin/tsc --target es2022 --module esnext --moduleResolution bundler --strict --skipLibCheck --noEmit --resolveJsonModule "$exp/capture.ts" "$exp/verify.ts" "$exp/publish.ts"
```

## 设计参照

参照 [Sucker Punch 环境团队复盘](https://blog.playstation.com/2020/07/09/crafting-the-world-of-tsushima/) 的远景引导思路，用南门、侧阁和山顶塔区分方向。参考 [Holodeck 2.0](https://arxiv.org/abs/2508.05899) 将物件设想和空间约束分开验证。近处程序树沿用已有 [ez-tree](https://github.com/dgreenheck/ez-tree) 接口。场景与自制模型均为原创，不含游戏地图或角色复制。
