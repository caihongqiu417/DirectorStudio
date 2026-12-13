# 三维特效与结构素材

`Effects` 读取 SDK 当前帧和历史曲线，附到 Three.js 场景。它不做命中判定。坐标为右手系、Y 轴向上，距离为米，时间为秒，颜色为 sRGB 十六进制。

```ts
import {Effects,EffectLights} from './vfx/index.js'
import {createForm} from './vfx/generator.js'
const layer = new Effects()
const lights = new EffectLights()
scene.add(layer.root,lights.root)
const form = createForm({symmetry:'pair',blade:'plate',count:4,layers:2,sweep:.44})
const edited = {...skill,shape:'custom' as const,form}
const frame = runtime.sample(edited,initialActors,time,releasePoint,aim)
layer.sample(edited,frame,currentActors,time,time < edited.release ? palm : releasePoint,aim)
lights.sample(layer)
// 离开场景时释放
layer.root.removeFromParent()
layer.dispose()
lights.dispose()
```

## 光色与墨色

把 `skill.expression` 设为 `{weight:1,amplitude:1,shade:'ink'}` 可以试放墨色。已调过力度和幅度时只改 `shade`。选择 `'light'` 或省略 `expression` 沿用原来的光色。两种外观共享运动轨迹、范围判定、触发时间和命中开关 `skill.impact`。

主体使用不透明表面并写入深度。墨色的底色保留当前图层的色相，轮廓和反光取自辅色。拖尾和地面墨迹采用常规透明混合，光粒使用加法混合。一次范围接触只铺一组地面笔触，免疫目标不会触发这组笔触。切换时复用同一套材质和灯光。

自定义着色器可读取 `Batch.commit` 设置的 `inkMode`、`tint` 和 `accent`。颜色为线性 RGB。只读取顶点色的宿主能得到调整后的底色、辅色与几何轮廓，细线、反光与混合效果仍需在宿主材质中实现。可用 `node --import tsx --test tests/inkEffects.test.ts` 检查材质状态和逐帧几何。

初始演员快照用于确定目标和计算路径。当前演员姿态用于蓄力与状态跟随。接入方每次释放分别持有特效实例，回拖到目标秒数时直接再次采样，无需累加前帧的粒子。可拾取层以 mesh.userData.part 标识。粒子光晕不拦截射线。主体半径控制造型的整体比例，接触半径和作用范围独立控制逻辑。几何细枝、弯折与余辉可超出主体半径。

## 光色与命中

场景中只创建一个 `EffectLights`。每帧完成所有技能采样后调用 `lights.sample(layer,chainLayers)`，先把不参与演出的图层设为 `root.visible=false`。三盏常驻点光源分别照亮掌心、飞行路径与命中位置，不投影。多弹或联动同时存在时，按发光强度计算各阶段的重心，限制合计强度，避免改变灯数和编译新的场景材质。聚合后的灯光无法分别照亮相距很远的每个目标。只做几何导出时无需创建灯光池。

可选的 `skill.look.charge`、`trail`、`impact` 各自覆盖蓄力、拖尾、绽放的主色，未填写时沿用技能主色。颜色为 `#RRGGBB`，边缘色共用 `skill.accent`。主命中形态由 `skill.look.burst` 选择，`bloom` 为默认花开，`wave` 为涟漪，`spiral` 为旋涡，`shards` 为碎晶。地面标记保持原作用半径。扩散与免疫有独立简化反馈。贴地的精灵按到 `aim.y` 平面的高度调整倾角，当前适配水平场地。

## 程序生成

结构库是可序列化的 Form 列表。findForm 依据指定结构参数检索，返回副本；createForm 在没有命中时补全参数，形成新的可编辑结构。二者都能在没有浏览器的环境中调用。几何生成不读取技能名称、场景名称、角色名称或素材名称。分发工程只需保存形体数据。当前生成器适合有规律的立体花片、翼片、晶针和装甲板结构，无法单独推导任意生物的骨架与写实网格。

| 参数 | 含义 |
| --- | --- |
| symmetry | 左右镜像、径向或螺旋 |
| blade、core | 叶片截面和中心几何 |
| count、layers | 每层片数和层数。镜像时 count 按每侧计算 |
| width | 宽度与长度的比例 |
| curve、sweep | -1 至 1 的有符号弯曲与后掠，连续压缩极端折角 |
| spin、flutter | 整体旋转弧度每秒、振动频率赫兹 |

## 渲染和复测

1. 在 SkillStudio 下执行 `node --import tsx --test tests/vfx.test.ts`，检查回拖、重新生成、零位移与垂直飞行、过期清理、跨参数组合和带状网格接缝。
2. 执行 `node tests/vfx-preview.mjs C:/临时目录/新建材质复拍`，在 Chrome 独立渲染 32 张材质和造型检查图，查看输出的 review.json。此处只有局部几何。地面涟漪试验比较粒子深度测试开关对应的像素，只有地板为不透明物体，披露色差超过 2 个量化级的像素数。加 `--capture --single-sample` 时仅生成单采样的 ground.html 与脚本，便于 RenderDoc 检查像素历史。
3. 工作台本机服务已运行时执行 `node tests/vfx-continuity.mjs C:/临时目录/新建接续复拍`，自动从空工程编辑，保存可重开工程、工作台全身及近景原速视频和逐帧接口误差。换新目录并加 `--ground` 可从手工新建调整三处颜色、地面落点、绽放与镜头，输出全身、演出、俯视片段。需要本机 ffmpeg。测试通过 Playwright 为当前页面临时打包最新 UI 源码，保留工作台已发布文件。
4. 对上一步的同一目录执行 `node tests/vfx-playback.mjs C:/临时目录/新建接续复拍`，让 Chrome 按正常速度解码整段成片。playback.json 包含解码总帧数、丢帧数与墙钟耗时。此数据只反映录像播放情况，视口实时帧率需要另外测量。

在首轮近景里发现浅色混合丢失色差，随后为材质拆分暗面、主体色和边缘高光。工作台第 41 帧附近还看到金色细丝的折角。复测时让飘带末端对应主体横轴，用正交截面、最小采样细分与同一中心点保持连接。全身和近景各 82 个有效采样中，轨迹终点与主体中心最大距离为 0 米；单元测试再抽查实际网格截面中心误差小于 1 微米。误差记录只反映几何接续，画面还需结合角色动作复看。

## 复用来源

当前使用 [Three.js](https://github.com/mrdoob/three.js) 的 CubicBezierCurve3 构建翅缘，用 [CatmullRomCurve3](https://threejs.org/docs/#CatmullRomCurve3) 与 Curve.computeFrenetFrames 对 SDK 历史点采样。中心体使用 SphereGeometry 和 TorusKnotGeometry。主体、飘带和光粒分别采用动态交错缓冲和着色器分批提交，参考 [three.quarks](https://github.com/Alchemist0823/three.quarks) 的分批组织方式。Three.js MIT 许可随运行包分发。此处没有复制第三方特效资产。
