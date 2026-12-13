# 造境 · 局部上色

在 [独立工作台](http://127.0.0.1:48234/) 从空地开始。左键点一下或拖动，右键转视角，中键平移，滚轮缩放，Alt 加左键把目标点移到笔尖下。顶部能直接看正面、背面和上方。外圈是笔宽，内圈是满浓度范围。笔宽用厘米显示，保存时换成米。做旧、上色、花边和擦回去各记住上次的参数。

可连续试几笔，切到“对照原版”时不改变机位。“确认采用”才提交，“放弃”丢弃这一组。撤销和重做每次预览一笔，也需要确认。Esc 取消正在画的一笔或当前预览。Ctrl+S 另存已确认版本。重开后可以继续擦、画、撤销或重做。打开另一份工程也先预览。离开页面前请手动另存，实验页没有自动保存。

## 看实测

证据根目录为 `C:/Users/26349/Documents/ZaojingReview/SurfacePlay-1213/`。从 [交互对照与视频](file:///C:/Users/26349/Documents/ZaojingReview/SurfacePlay-1213/看效果.html) 或 [九张视口过程图](file:///C:/Users/26349/Documents/ZaojingReview/SurfacePlay-1213/局部上色.png) 开始。下表路径都相对证据根目录。三个目录分别保留了 `review.mp4`、`review.jpg`、`events.json`、`video.json`、录屏帧、完整界面 JPG 和视口原始 PNG。

| 实测与可编辑工程 | 检查结果 |
| --- | --- |
| `author2/roof.zaojing`，108.12 秒 | 空地搭屋，俯看前坡铺青底和金边，门前地面做旧，擦掉中段，撤销后保存。重开点“重做”能再看擦除。预览中另存的 `preview-save.zaojing` 没有未确认笔迹。背面前后、对照原版、撤销、放弃、重新打开、再重做各自对应的视口 PNG 的 SHA-256 完全相同。 |
| `cross2/0.55-wall.zaojing`、`cross2/1.85-wall.zaojing`，84.56 秒 | 混凝土墙缩放 0.55 与 1.85 倍，墙与立柱左右换位，偏航 +28° 与 −28°，横扫 440 屏幕像素。第一笔两个蒙版分别有 24,864 和 285,064 个非零纹素。柱宽为 0.5 倍缩放米，统计柱后中心左右各 0.17 倍缩放米的内带，均为 0 个着色纹素。移柱检查留白，翻面 PNG 与修改前一致。移柱、换位工程由测试脚本在独立副本上改变节点，`*-relocated.zaojing` 中还能点擦。 |
| `old2/mountain.zaojing`、`old2/garden.zaojing`，128.64 秒 | 只读打开同级 `workshop/roundtrip.zaojing` 和 `pattern-ui03/garden.zaojing`。锁定的驿站拒绝落笔，路边地面可做旧。前者另存后世界数据深比较相同，原附件字节相同，重开同机位 PNG 相同。后者在林间地面画后另存。 |
| `author2/roof.glb` 和 `old2/mountain.glb` | Three.js GLTFLoader 回读 8 块、312 三角形及 4 块、342 三角形。独立解码 PNG 与已采用笔迹合成值比较，524,288 和 262,144 个纹素透明度均无误差。反算顶点的归一化 UV 最大误差分别约 1.20e−7、1.35e−7。详见同名 `-audit.json`。 |

设备为 Ryzen 9 8945HX，Chrome 无头模式，ANGLE SwiftShader 软件 WebGL2，1380 × 860。录屏用浏览器截图事件的原始时间戳编码可变帧率 H.264，包括真实等待。三段分别有 110、104、62 个浏览器画面，录屏时长与捕获首尾相差均小于 0.06 秒。界面静止时没有新帧，不能把这个帧数当成渲染帧率。没有使用模型、独显抓帧或外部素材服务。

复看首版发现整个场景随画笔重复渲染，调色板越界。现按机位缓存底色和深度，只有场景和机位改变时重画底色，调色板也已收窄。初次分段每隔 3 屏幕像素重新计算整个笔径，后改为连续同平面只扫一次。对照 `cross/events.json` 与 `cross2/events.json`，大墙单次远拖从 9403 ms 降到 2791 ms，七步花边从 4738 ms 变为 5148 ms。两版这些墙面截图哈希相同。计时含自动化输入、软件渲染与录屏，机器有并行负载，单次样本不能证明普遍提速。仍有明显卡顿，尤其是大笔径、转动镜头和首次加载。

## 接在哪里

- `renderer/viewport.ts` 原先通过 `renderer/surfaces.ts` 的 `visibleStroke` 取得选中的物件。整面替换修改建筑的 wall / tiles 等字段，地形 patch 改的是地表混合。这里沿用同一个 `surfaceSampler` 获取对象编号、深度和法线。原始 `world.json` 的材质、UV、碰撞和节点结构保持不变。
- `layers.ts` 是独立数据与历史模块，只用 Zod、fflate 和标准 JS。用 `app/files.ts` 的 openProject / saveProject，以及 `app/project-layers.ts` 已有的 Extensions 透传 `surface-play/index.json` 和增量蒙版。其他扩展不重写。当前公共入口不会显示笔迹。外部程序若只重建 world 而丢弃 extensions，笔迹也会丢失。
- `receivers.ts` 在可见编号对应的静态网格上取首个三角形。按节点、几何签名、平面及朝向分开绘制。将每个蒙版纹素投回相机核对可见深度、编号与法线。地形用三角形重心插值计算高度。光标中心越出该面就断开。地形之外只收同一网格内朝向一致、离平面不超过 0.25 mm 的三角形。
- `painting.ts` 用米制线段到纹素的最短距离连续填色，做旧用固定空间噪声，花边相位随弧长累积。单笔浓度不随事件数叠加。擦除只减少笔迹层透明度。笔迹网格在 SceneView.root 之外，与接收表面使用相同顶点，开深度测试、关深度写入，不进入选取树、碰撞或地形缓存。
- `stage.ts`、`main.ts` 是实验页的视口和交互。主线已有 SceneView 时只挂下面的模块，保留主线照明和渲染，不必照搬独立页的帧缓存。每次重新编译场景时释放旧接收器和采样器并重新绑定。主线已有提案时禁用画笔，笔迹提案期间禁用会替换工程的操作。宿主若支持异步编辑，在确认时再核对工程 ID、版本、锁和 SceneView 身份，过期就丢弃重画。

### 最小调用

以下导入路径以本目录为准。调用者提供 `project: Project`、由同一工程编译的 `view: SceneView`、`gl`、相机 `camera`、实际采样宽高 `w,h`、风时钟 `time` 和左上原点的 0 到 1 屏幕坐标 `u,v`。示例展示一次点按。渲染由宿主驱动。

```ts
import { surfaceSampler } from '../../renderer/surfaces.js'
import { saveProject } from '../../app/files.js'
import { Journal, readLayers, writeLayers } from './layers.js'
import { Receivers } from './receivers.js'
import { PaintView } from './painting.js'
import { publish } from './publish.js'

const { world, media, extensions } = project
const targets = new Receivers(view)
const ink = new PaintView(targets)
const history = new Journal(readLayers(world.id, extensions), face => targets.writable(face))
ink.show(history.head)
const sampler = surfaceSampler(gl, view)
const frame = sampler.capture(camera, w, h, time)
const hit = targets.hit(camera, u, v, frame)
if (!hit) throw Error('请在可画的表面落笔。')
const pen = ink.begin(hit, frame, {
  tool: 'trim', color: '#e6b04d', width: 0.48, hardness: 0.9, opacity: 1
})
pen.move(hit)
pen.flush()
// 拖动期间固定相机，继续 pen.move(targets.hit(camera, u, v, frame))
// 每帧 pen.flush() 后重绘。抬笔时才生成预览
const draft = history.propose(pen.end())
ink.show(draft.next)
// 切原版用 ink.show(history.head)，切回用 ink.show(history.current)
function decide(approved: boolean) {
  history.resolve(draft.id, approved)
  ink.show(history.head)
}
function saveConfirmed() {
  return saveProject(world, media, writeLayers(world.id, history.head, extensions))
}
async function exportInk() {
  if (history.pending) throw Error('请先决定是否采用。')
  ink.show(history.head)
  return (await publish(ink)).blob
}
// history.history(-1) 或 history.history(1) 同样返回待确认的提案
// 关闭时先 sampler.dispose() 和 ink.dispose()，再由宿主释放 view
```

### 数据约定与边界

右手系、Y 向上，长度为米。扩展格式 `zaojing/surface-play@1`，cursor 表示前多少笔已生效，后面保留重做记录。未采用的草稿不会装包。每笔存一个接收面、笔刷参数和若干 2 m × 2 m 的块坐标。第 i 笔第 j 块为 `surface-play/i-j.a8`，从 0 开始编号。每块 256 × 256，8 位线性覆盖度，行沿局部 v 增长，列沿 u 增长，128 纹素/米。每个纹素中心偏半格。地形 u 对应 X，v 对应 −Z。建筑使用缩放后的局部坐标和面法线建立正交基，细节见 Chart 构造函数。保存的是栅格蒙版与参数，目前不能像矢量曲线那样编辑历史控制点。

- 笔宽 8 至 320 厘米。单笔最多尝试 64 块，整个历史最多 1024 块原始蒙版，共 64 MiB。显存和浏览器实际占用更高。大工程未压测。UI 适合桌面鼠标。
- 平面墙、平直屋坡和地形为主要对象。曲面只能分面画，折面不会自动展开。共面同向同网格的分离片可能共用一个笔刷范围。地形半径按水平距离度量，陡坡会拉伸。掠射、亚像素遮挡、极细结构和半透明物件没有全面验证。静态道具、实例与水面仅参与可见性，不能直接受笔。
- 实验页为了让可见判定一致，隐藏未参与采样的动态地被细节、冻结风时钟，简化了环境反射与阴影。原工程保留原设置。通过软件 WebGL 的 ID、深度、法线读回和移柱检查确认遮挡，未做 RenderDoc 像素历史验证。
- 已验证同一节点刚体平移、转向、两种绘制尺度。拓扑签名变化或节点消失会跳过失配笔迹，保留附件并阻止不完整导出。笔后重新缩放会带动既有图层，新的笔迹可能使用另一局部比例，跨比例擦除未解决。道路生成网格可能随位置改变，需要重新匹配。地形以地幅为键，同幅地形重塑后会跟随新高度。
- `renderer/exchange.ts` 会从已确认世界重新编译，不读取此扩展。实验页另用 `publish.ts` 将采用的笔迹裁到各自 UV 方块并导出独立 GLB，使用世界坐标、米制、透明 PNG、单面三角形，沿面法线抬高 1 mm。用原点、单位缩放、零旋转叠到原场景。保留接收节点编号，不含原场景，不改共享发布包。没有验证 Unity 或 Unreal 的透明排序、远距深度偏差和跨引擎导入。

## 复现

使用 MapStudio 已有 Node 24、依赖、已安装的 Chrome 和 FFmpeg。无需安装软件。第一次在 PowerShell 运行下列命令。端口已在监听时直接打开页面，跳过启动命令。

```powershell
Set-Location -LiteralPath 'D:\Cdev\DirectorStudio\MapStudio'
$out = 'C:\Users\26349\Documents\ZaojingReview\SurfacePlay-1213'
New-Item -ItemType Directory -Force -Path $out
$env:TEMP = $out
$env:TMP = $out
$env:MAP_DIST = Join-Path $out 'dist'
$s = 'experiments/surface-play'
node $s/serve.mjs
```

服务只监听 127.0.0.1:48234，只提供实验页和工程已有纹理、天空及模型。第二个终端先执行上面的环境设置，省略最后的服务命令。测试自动启动独立 Chrome，并断言实际设备含 SwiftShader。复跑同名测试组会覆盖该组的实验输出。旧作品测试读取 `ZaojingReview/workshop/roundtrip.zaojing` 与 `ZaojingReview/pattern-ui03/garden.zaojing`。

```powershell
node node_modules/typescript/bin/tsc -p $s
node --import tsx --test $s/layers.test.ts
node --import tsx $s/review.mjs author2
node --import tsx $s/review.mjs cross2
node --import tsx $s/review.mjs old2
node --import tsx $s/audit.mjs
node $s/record.mjs
node $s/evidence.mjs
```

## 调研依据

[Hanrahan 与 Haeberli 的三维直接绘制论文](https://people.csail.mit.edu/ericchan/bib/pdf/p215-hanrahan.pdf)提出在物体表面直接绘制。这里把覆盖度留在接收面坐标中。[Epic 笔刷工具](https://dev.epicgames.com/documentation/en-us/unreal-engine/mesh-paint-tool-reference-in-unreal-engine)提供笔径、衰减和背面过滤的交互参考。[Epic 的 UV 要求](https://dev.epicgames.com/documentation/en-us/unreal-engine/setting-up-a-material-and-mesh-for-texture-color-painting-in-unreal-engine)解释重复 UV 对局部着色的影响。现有 Batch 按材质合批并重复采样，因此给笔迹单独分块。[Three.js 贴花示例](https://github.com/mrdoob/three.js/blob/dev/examples/webgl_decals.html)和[投影几何说明](https://github.com/mrdoob/three.js/blob/dev/docs/pages/DecalGeometry.html.md)用于对照射线与投影裁切，折角处选择停止当前平面。
