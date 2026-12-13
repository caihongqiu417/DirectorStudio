# 造境 · 光色试片交接

2026 年 12 月 12–13 日。只扩展 MapStudio 下的 renderer/lookdev、app/lookdev、tests/lookdev。三个 local-light 子目录由另一个对话独立负责。本线只读它的接入代码、确认版工程和测量记录。未写共享入口、SDK、原工程、StudioBridge 或服务。未安装新依赖。未占用硬件 GPU，未调用模型或外部付费服务。

[离线审片页](C:/Users/26349/Documents/ZaojingReview/Lookdev-1212-d4b7/review.html) · [从空地到成景的操作图](C:/Users/26349/Documents/ZaojingReview/Lookdev-1212-d4b7/process.png) · [实速编辑](C:/Users/26349/Documents/ZaojingReview/Lookdev-1212-d4b7/player/edit.mp4) · [走近转身](C:/Users/26349/Documents/ZaojingReview/Lookdev-1212-d4b7/motion/compare.mp4) · [局部灯四格交叉复测](C:/Users/26349/Documents/ZaojingReview/Lookdev-1212-d4b7/combination-walk/four.mp4) · [测量汇总](C:/Users/26349/Documents/ZaojingReview/Lookdev-1212-d4b7/summary.json)

## 先运行

在 D:\Cdev\DirectorStudio\MapStudio 下执行。独立入口在内存中构建，绑定回环随机端口。仅转发本机素材的只读 GET，优先复用 47960，另有端口可指定 LOOK_DATA_PORT。未检测到素材服务则读 data。无需改动 dist、重启服务或启动模型。

```powershell
$env:TSX_DISABLE_CACHE='1'
node tests/lookdev/serve.mjs
```

打开终端打印的网址。选一组试拍场景或打开工程，点「改动前」「看预览」对照，采用后输入一句氛围描述或点加号选图。图可单独用，文字可叠加。右键绕看，滚轮走近，点「走进去」后用 WASD 加拖动转身。切换机位、暂停风动或拖到指定秒数再对照。「改动前」切换工程快照，「原渲染」只切换显示算法。未采用时禁用保存和覆盖式提案。撤销和恢复也需确认。入口支持开包、取景、调整氛围和保存，完整几何编辑请用公共工作台。新开工程前请主动保存，独立页不读写公共 IndexedDB。

已实际保存并重开 [风与树荫](C:/Users/26349/Documents/ZaojingReview/Lookdev-1212-d4b7/player/breeze.zaojing)、[参考图调光](C:/Users/26349/Documents/ZaojingReview/Lookdev-1212-d4b7/player/reference.zaojing)、[旧工程续改](C:/Users/26349/Documents/ZaojingReview/Lookdev-1212-d4b7/player/existing-edited.zaojing)，另有 [夕阳提亮确认版](C:/Users/26349/Documents/ZaojingReview/Lookdev-1212-d4b7/player/sunset.zaojing)。工程沿用 zaojing/world@1、右手系、米、Y 向上、地面 XZ、角度为度。太阳时刻为场景小时，曝光为 EV，风、云、雾、湿度为 0–1 强度，时间轴和风动相位单位为秒。灯光实验开关属于视口，本轮保存的工程可在旧工作台重开，旧工作台只显示已有渲染能力。

## 与局部灯光师的交叉复测

按总协调要求复用[对方给出的已确认输入和机位](C:/Users/26349/Documents/ZaojingReview/LocalLighting-20261212/sightlines-gTjvF5/exposure-input.json)，只跑一轮固定灯位的交叉复测。先核验两个包的 SHA-256 和除灯节点外的整个世界相等。先装 installLocalLights，再装 installLook。每个机位取未布灯和已确认两盏顶灯各一份，同帧分别用原 Film 和全部实验项。未再次寻优或改写灯光。静帧 876 × 726，时间 0 秒。四格片左列未布灯、右列两盏灯，上排原渲染、下排新渲染。运动按交接的 72 个相机、832 × 468、帧号 / 24 秒。第 0 帧起算。

[静帧与探针](C:/Users/26349/Documents/ZaojingReview/Lookdev-1212-d4b7/combination/combination.json) · [四种近机位原图](C:/Users/26349/Documents/ZaojingReview/Lookdev-1212-d4b7/combination) · [72 帧记录](C:/Users/26349/Documents/ZaojingReview/Lookdev-1212-d4b7/combination-walk/combination.json) · [移除全局层并重开未布灯版本](C:/Users/26349/Documents/ZaojingReview/Lookdev-1212-d4b7/combination/restored.json)

| 同一版渲染下增加局部灯的效果 | 原 Film | 实验全开 |
| --- | ---: | ---: |
| 正面 64 个笔刷样点的显示增益 | +0.911 EV | +0.543 EV |
| 笔刷样点归一化红蓝差增量 | +0.161 | +0.103 |
| 选外样点平均亮度绝对变化 | 0.203% | 0.287% |
| 保护样点数 | 32 | 20 |
| 保护样点最大亮度 / RGB 单通道变化 | 0 / 0 | 0.0241 / 0.0392 |
| 近机位 82,465 个可见石像像素整体增益 | +0.1968 EV | +0.1213 EV |
| 近机位原 6,089 个亮背景像素被遮挡 / 新增剪切 | 0 / 0 | 0 / 0 |
| 72 帧新增主体或亮背景遮挡帧数、亮背景新增剪切帧数 | 0、0 | 0、0 |

- 仍能提亮并偏暖。沿用局部灯 director.ts 的标准，保护样点峰值上限 0.035 和 0.06，新增触顶为零，遮挡率不超过 8%。两组探针均通过保护和有效性判断。请求 +0.90 EV，误差超过 0.22 EV 仍算部分达到。**实验全开仅部分达到**。笔刷用给定包围框、三个归一化点和半径 22 CSS 像素重新光栅化，直接调用对方 gather。对方现场鼠标落笔记录为 +0.96 EV，三点复播为 +0.91 EV，不混用。整物件统计另按 image-review.py 的线性亮度均值比，近机位原 Film 的像素数、亮背景数和增益与原实测相符。反面局部增益约 +0.0013 EV，不能说转身后各面均被提亮。
- 保护区会随天空方位、色调映射改变。原规则为天空或轴深超过 8 米且未布灯时线性亮度至少 0.72，排除石像。按新版自身阈值，近机位没有这样的像素，72 帧仅 14 帧有，故另固定原版掩模复核。在近机位这 6,089 像素的局部开关亮度差为 0。固定掩模下左侧静帧最大差 0.0406，运动第 63 帧（2.625 秒）达 0.0658，超过 0.035 的保护样点参考限，**不能认定原高亮区全程不受影响**。原 Film 同帧为 0.0082。未修改对方标准。第 37 帧的 11,386 个原亮背景像素均保持可见。
- 四个机位两份工程分别关闭全局层，像素哈希均回原值。卸载全局层、换回原未布灯工程，近机位 PNG 字节一致。切回历史工程和卸载局部灯适配器是两个动作，已确认灯节点由工程持有。
- 主线接力时，请在求解之前启用最终全局外观，保留原笔迹、原高光保护范围和机位。更换全局光色后重测局部灯，若增益不足，另提灯功率或灯位预览。不要将已有灯静默放大。本轮没有重算新灯位，也没有接公共工作台。

## 视觉依据与修改原因

[Sucker Punch 世界构图](https://blog.playstation.com/2020/07/09/crafting-the-world-of-tsushima/) 中的成组植被和大色块用于测试场景的主次关系。[团队的 SIGGRAPH 灯光分享](https://www.realtimerendering.com/advances/s2021/jpatry_advances2021/index.html) 区分直射、天空与反弹光、镜面响应、空气和显示映射。本实验沿用已有天空、半球光和单次深度雾，没有烘焙光照探针、体积多次散射或完整全局光照。

[Reinhard 等的明暗压缩研究](https://research-information.bris.ac.uk/en/publications/photographic-tone-reproduction-for-digital-images/) 提供曝光与高亮端分开处理的依据。实现复用 [Three.js r183 的 ACES 与 Neutral](https://raw.githubusercontent.com/mrdoob/three.js/r183/src/renderers/shaders/ShaderChunk/tonemapping_pars_fragment.glsl.js) 和 [标准材质管线](https://github.com/mrdoob/three.js/blob/r183/src/renderers/shaders/ShaderLib/meshphysical.glsl.js)。图像输入借鉴 [Reinhard 等颜色统计](https://www.cs.tau.ac.il/~turkel/imagepapers/ColorTransfer.pdf) 与 [Bae 等的明暗分布](https://people.csail.mit.edu/soonmin/photolook/)。本地最长边 128 像素的透明度加权分位数和红蓝差只估计曝光、冷暖、日照、雾感。没有重建图片、推断绝对光度、全屏统一增饱和或调用视觉模型。中文为可组合的属性与限制词规则，不能保证理解开放式描述，未识别且无改动时提示重试。

| 独立开关 | 观察与实现 |
| --- | --- |
| 曝光 | 原版对整个 HDR 乘曝光，强主光与红花存在单通道触顶。按曝光后的线性峰值提暗部，0.64 以上用连续肩部压缩，保留一次 ACES 曝光。接近色域边缘的彩色高光过渡到 Neutral。第一版花田近景剪切从 0.5224% 增到 0.5629%，调整后同帧降为 0。 |
| 天空补光 | 原天空和环境使用固定方位偏移约 +24°，HDR 各自有亮区。按半球立体角与高亮权重估算主亮区，三个天空的质心方位约 62.3°、53.7°、42.2°，分散时不强行旋转。同步天空和环境绕 Y 对齐，按上半球均值约束环境强度。低角度日照补少量天空与地面反弹。只对齐方位，不能消除 HDR 内已有太阳高度或所有双光源。 |
| 主光与阴影 | 保持原太阳方向和阴影范围，根据日照、云量调整直射份额和 PCF 半径。晴日林路单开此项全画面平均亮度由 77.76 到 80.91，原暗区仅由 29.95 到 30.05。 |
| 材质反射 | 原湿度降低粗糙度后还乘 ORM。给带粗糙图的非金属多孔面保留粗糙下限，分别调节间接镜面分量。只改 Palette 有材质标识的临时克隆。雾天机库单开此项亮度平均绝对差 1.96 级。未接自定义 GLB 材质或水面反射器。 |
| 空气透视 | 旧版按视线与主光夹角将亮斑直接加在雾后，近处实墙也受影响。改为按米制路径消光，散射受云量、太阳强度和角度限制，天空与真实表面分开。独立天空项会在石拱逆光帧造成 1.8233% 通道触顶，需同时看高光保护。 |
| 地被层次 | 旧草已有生长场，但六层扇叶共享相近尺度。按草根的世界 XZ 和层号在成片区域缩短部分草梢，调整干湿色群。根点、风相位、横向边界及导出不变。夕阳花田单开地被的平均绝对差 6.36 级，无草机库为 0。根数未变，树木原型及远山几何仍有重复感。 |

测试内容只在 scenes.ts。林路以两侧树冠夹出屋檐和亮路，行李留在树下。机库的箱子和围挡让开门洞与通道。花田的断栏和藤筐旁保留小块红花，远处留出天际线。沙庭的断柱、石像和旧灯围绕逆光石拱。所有位置均为可编辑测试节点，渲染器不读取示例名称、坐标或提示词。

## 画面与时间证据

[逐机位参数、通道哈希和测量](C:/Users/26349/Documents/ZaojingReview/Lookdev-1212-d4b7/final/metrics.json) · [操作快照与实际视角](C:/Users/26349/Documents/ZaojingReview/Lookdev-1212-d4b7/player/steps.json) · [相机路径、耗时和重复帧](C:/Users/26349/Documents/ZaojingReview/Lookdev-1212-d4b7/motion/walk.json)

Chrome 158.0.8127.37，Windows，AMD Ryzen 9 8945HX，WebGL 2 经 ANGLE Vulkan SwiftShader 软件光栅。14 项专属 Node 测试和独立严格 TypeScript 检查通过。四种场景各以晴日、湿雾、薄云日落三种天气确认独立工程，共 12 组主镜头。另加树荫、室内向外、地面近景、背光和已有「山路来信」两个机位，共 18 组。晴日为 14.6 h、云 0.09、雾 0.21，湿雾为 8.3 h、云 0.86、雾 0.88，日落为 17.45 h、云 0.18、雾 0.44。侧重天气与光照，未模拟降雨粒子。

每组固定确认世界、取景、1.25 秒、960 × 540，原版和全部打开后再还原。另四组逐项独开六层。所有 18 组原版和新版的可见面 ID、深度、法线哈希相同，还原后 PNG 一致。SDK 的可见面通道本来就排除装饰草，不能据此断言草叶逐点重合。统计亮度为 sRGB 八位数值的 Rec.709 加权，阈值不用于物理测光。原暗区限定为原版有表面且亮度低于 48 的像素，细节指标是暗区内水平邻接像素亮度绝对差的均值。剪切指任一通道达到 254，另记三通道均至少 251 的近白率。

| 机位 | 原暗区均值 → 新版 | 暗区相邻差 | 通道剪切率 |
| --- | ---: | ---: | ---: |
| 树荫 | 30.06 → 42.86 | 4.26 → 5.86 | 0.0096% → 0 |
| 室内向外 | 15.48 → 19.05 | 1.95 → 2.43 | 0.0004% → 0 |
| 花田地面 | 31.01 → 39.83 | 4.09 → 6.18 | 0.5224% → 0 |
| 石拱逆光 | 33.71 → 40.72 | 1.69 → 2.39 | 0 → 0 |
| 日落机库 | 34.14 → 30.28 | 1.66 → 2.81 | 0.0224% → 0 |
| 旧工程背面 | 27.80 → 30.68 | 2.55 → 3.17 | 0.0060% → 0 |

18 组全部打开时任一通道剪切率均为 0，17 组暗区均值上升。日落机库移除穿墙亮斑后部分阴面仍过暗，亮度不超过 12 的像素从 0.61% 增至 2.98%。晴日机库内望外仍有 24.18% 的像素不超过 12。此类区域值得单独布灯。邻接差可能包含噪声，不等同于玩家识别率。

- 原速编辑保留 Chrome 实际呈现时间和等待，1440 × 900，79.33 秒，按 24 fps 编码保时长。Playwright 从独立空页点选测试内容，真实点击比较、采用、输入、文件选择、放弃、撤销预览、存包和重开。使用已有轨道控制器，轨道模式的极角受限，仰拍会自动抬高眼点，UI 的准确机位见 steps.json。定量机位另走独立暂停视口的 renderAt。文字「风大点，树下还能看清」将风从 0.33 调到 0.58，曝光 +0.32 EV，日照改为 0.8011。「亮一点但别把夕阳洗白」保持时刻和暖度，曝光 +0.36 EV，日照 0.7792，画面均值 144.57 → 153.41，近白率均为 0。图片输入取自另一场景的实机日落帧，重开后核对 sky 与 ID。
- 原速走近转身按每侧 640 × 360、24 fps 缓存 120 个相同机位与时刻。测量从 renderAt 到同步读回一个像素，不含 PNG 编码，含驱动等待与 CPU 工作。原版与新版中位数 883 / 866 ms，P95 为 1553 / 1696 ms。静帧首帧含编译，不能用作性能收益。软件端达不到实时。第 0、30、60、90、119 帧回采两版各 5/5 逐像素相同。第 64 帧邻帧全屏均值变化最大，原版 1.82、新版 1.87 级，复看 63–65 帧可见视线由屋檐移向亮坡。该值包含真实运动，不是无闪烁证明。
- 石拱柱边在 1.25 秒出现颗粒，单独关泛光后消失。原版 AO 与泛光共用屏幕位置抖动。改为独立采样方向，按透视深度比限制背景高光串到前景。[原采样](C:/Users/26349/Documents/ZaojingReview/Lookdev-1212-d4b7/final/glow-on.png) · [关闭泛光](C:/Users/26349/Documents/ZaojingReview/Lookdev-1212-d4b7/final/glow-off.png) · [修后](C:/Users/26349/Documents/ZaojingReview/Lookdev-1212-d4b7/final/glow-fixed.png)。左上原点像素 (758,261) 的 RGB 为 (177,169,166)、(34,37,50)、(34,37,50)。柱边 x 635–765、y 150–330 内，相对关泛光红通道高出 30 级以上的像素由 2826 降至 146。此范围只用于复核。
- RenderDoc MCP 的 SwiftShader 抓取超时。又用 D3D11 WARP 软件驱动在单采样诊断页复播，延迟 46 和 154 帧的文件都只有 16 次绘制、0 个命名 pass、0 条高严重消息。最后事件 100 为浏览器加载界面，1002 × 709 的 BGRA 目标。[导出事件图](C:/Users/26349/Documents/ZaojingReview/Lookdev-1212-d4b7/rdc/renderdoc-mcp-export/rt_100_0.png)。没有取得目标帧的绘制、深度测试与像素历史，不能将上述视口读回等同于 GPU 事件验证。

## 公共接线与撤回

独立入口已实际调用以下接口。主线在拥有 Viewport 的位置安装一次即可，建议只在成景透视启用。原渲染、勾选层和全开可随时切换，切换后调用 draw。使用现行 Film 字符串接口、Three.js r183、ACES 成景、PCF 影图。Film 着色器若改名，需核对 replace 的锚点。额外 Film 有独立多采样缓冲，增加显存；材质变体在切换场景或卸载时释放。重复安装前先卸载。未测生产 GPU、其它引擎和超大图。

```ts
import {installLook,complete} from './renderer/lookdev/index.js'
import {mood} from './app/lookdev/intent.js'
import {imageCanvas,saveProject} from './app/files.js'
import {installLocalLights} from './renderer/lookdev/local-light/spatial.js'

const lamps=installLocalLights(viewport) // 主线也接局部灯时，在首次 show 前安装
const look=installLook(viewport,complete)
await viewport.show(session.world,media)
look.set({air:true}) // 只测空气和泛光
viewport.draw()
look.set({})        // 原版
viewport.draw()
look.set(complete)
viewport.draw()

async function suggest(text:string,file?:File){
  if(session.preview)throw Error('请先采用或放弃当前预览')
  const revision=session.revision
  const c=file?await imageCanvas(file,128):undefined
  const pixels=c?.getContext('2d')?.getImageData(0,0,c.width,c.height).data
  if(session.preview||revision!==session.revision)throw Error('工程已变化，请重试')
  const values=mood(session.world.sky,text,pixels)
  const p=session.propose([{op:'sky',values}],'调整光色',revision)
  await viewport.show(p.world,media)
  return p
}
// 独立按钮分别绑定，保留用户看过的 proposal.id
const compare=()=>viewport.show(session.world,media)
const preview=(p:Proposal)=>viewport.show(p.world,media)
const accept=(p:Proposal)=>session.approve(p.id)
const reject=async(p:Proposal)=>{session.discard(p.id);await compare()}
const save=()=>saveProject(session.world,media)
function detach(){
  look.dispose()
  lamps.dispose()
  viewport.draw()
}
```

上例中的 Proposal 类型从 sdk/index.js 导入。SDK 记录的实际数据例为 `{op:'sky',values:{wind:0.58,exposure:0.32,sun:0.8011}}`。仅需实验工作台时，从 app/lookdev/panel.js 导入 mountLook，调用 `const desk=mountLook(root,choices); await desk.ready`。choices 为可省略的 `{title,ops,view}[]`，由宿主提供，示范见 tests/lookdev/player.ts。销毁时调用 desk.dispose()。主线若已有 Session，应只接渲染和 mood，沿用主线预览入口。

## 重跑

以下命令使用新目录，预先安装的 Chrome、FFmpeg、FFprobe 和工作区现有依赖。自动化逐个运行，不并发启动图形任务。若输入包另存他处，改入参即可。cross 另需局部灯线的源文件和交接目录。交叉对照只读现成包。report 校验视频解码、还原与图像读取，写出离线查看页。全部路径相对 MapStudio。

```powershell
$env:TSX_DISABLE_CACHE='1'
$docs=Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'ZaojingReview'
$out=Join-Path $docs ('Lookdev-'+[guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $out | Out-Null
$env:TEMP=$out
$env:TMP=$out
node node_modules/typescript/bin/tsc -p tests/lookdev/tsconfig.json
node --import tsx --test tests/lookdev/*.test.ts
$env:LOOK_OUT="$out\final"
node tests/lookdev/review.mjs "$docs\rehearsal\roundtrip.zaojing"
$env:LOOK_OUT="$out\motion"
node tests/lookdev/review.mjs --walk
$env:LOOK_OUT="$out\player"
node tests/lookdev/player.mjs "$out\final"
$lights="$docs\LocalLighting-20261212\sightlines-gTjvF5"
$env:LOOK_OUT="$out\combination"
node tests/lookdev/cross.mjs "$lights"
$env:LOOK_OUT="$out\combination-walk"
node tests/lookdev/cross.mjs "$lights" --motion
node tests/lookdev/report.mjs "$out"
```
