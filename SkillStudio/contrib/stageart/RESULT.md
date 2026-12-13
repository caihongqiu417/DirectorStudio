# 云上庭院实测记录

## 交接

生产入口 [index.ts](index.ts) 导出 `createStage(scene: THREE.Scene)`，返回 `{ sample(t), update(t), dispose() }`。主入口 [app/view.ts](../../app/view.ts) 的 `View.draw` 已由主会话接到 `scene === 'court'`。已有 `env.sample(t)` 和 `env.dispose()` 可直接使用。工程格式、角色实体、运行时 ABI 不变。当前 [sdk/document.ts](../../sdk/document.ts) 已包含 court 枚举，早期只认三种场景的版本打不开这些工程。场景线未写公共文件。

| 文件 | 作用 |
|---|---|
| index.ts、court.ts、stone.ts | 生命周期与灯光、倒角石台、程序笔触、金属纹样与脚下接触阴影 |
| paint.ts、valley.ts、garden.ts、balustrade.ts | 着色几何批次、雾谷拱桥、植被与风、栏杆叶灯 |
| court、swap、light、heavy、layers、miss 六个 .skillproject | 可编辑工程，前两份直接从工作台保存，后四份由 studies.ts 从已保存工程经 Session.propose 和 accept 派生 |
| preview.mjs、review.mjs | 内存构建及 49233 回环预览、真实工作台编辑与逐帧输出 |
| stage.test.ts、studies.ts | 独立测试、附加样例复现 |
| playback.mjs、values.mjs、compare.mjs | 原速播放与逐帧断言、显示亮度统计、同步对照和半速片段 |
| README.md、RESULT.md | 体验、来源与授权、接线、结果与限制 |

## 环境和复现

本次使用 Windows、Node 24.13、项目原有 three 0.183.2、tsx、TypeScript、esbuild、playwright-core、本机 Chrome、FFmpeg 9.0.1 与 ffprobe。测试只读公共工作台和素材。使用 ANGLE SwiftShader 软件 WebGL 2 缓存帧，未占用独显做并行录制。没有安装新包、模型或常驻进程。

从 SkillStudio 目录运行下列命令。输出根为 `%USERPROFILE%/Documents/SkillStudioDev/contrib/stageart`。独立预览和录像互斥，运行录像前请结束自己的预览。自动编辑在独立临时浏览器会话执行，录制会覆盖同名测试输出。重建派生样例时 studies.ts 只覆盖本目录四个派生工程。

```powershell
node node_modules/typescript/bin/tsc --noEmit --target ES2022 --module ESNext --moduleResolution Bundler --strict --skipLibCheck contrib/stageart/index.ts contrib/stageart/stage.test.ts contrib/stageart/studies.ts
node --import tsx --test contrib/stageart/stage.test.ts
node contrib/stageart/review.mjs draft edit wide near
node --import tsx contrib/stageart/studies.ts
node contrib/stageart/review.mjs original movie wide fx
node contrib/stageart/review.mjs movie wide fx film back swap top
node contrib/stageart/review.mjs movie lightPose light heavyPose heavy layers miss
node contrib/stageart/review.mjs movie bloom original fx
node contrib/stageart/review.mjs movie bloom fx film layers
node contrib/stageart/playback.mjs
node contrib/stageart/values.mjs
node contrib/stageart/compare.mjs
node -e "require('esbuild').buildSync({entryPoints:['contrib/stageart/index.ts'],format:'esm',bundle:true,external:['three'],outfile:require('node:path').join(require('node:os').homedir(),'Documents/SkillStudioDev/contrib/stageart/index.mjs')})"
```

`draft/01-empty.png` 到 `04-reopened.png` 记录了空工程、手工新建并进入视听预览、对比原版后采用、键盘换位和重开。编辑重跑会生成新技能 UUID，录像默认读本目录已收录样例。预览在内存中暴露测试视图引用，录像固定尺寸并暂停自动绘制，用工作台原本的 `View.draw`、原角色采样、特效和 WASM 逐帧求值。旧景对照只在测试输入的深拷贝中切为 dusk。新建与换位均通过真实工作台预览、采用和保存。

## 验收结果

通过严格编译、打包与 3 项独立测试。两次 Node 构造耗时分别约 134 与 1456 ms，波动较大，建议只在环境切换时创建。共 6 个网格、213487 个三角形、13585540 字节顶点和索引数据，未含纹理、影图和 JS 暂存。地面标称 0 米，径向 129 条射线最低采样在倒角处约 −9 毫米，台面无正向凸起。脚关节离地时接触纹理衰减，换位和移除后旧位置清空。双次释放、场景背景和雾恢复、宿主对象保留、六份工程校验与候选取消均通过。

在 `review/` 保留原速无声 H.264、同名逐帧 JSON、关键帧和抽帧图。首选 `compare.mp4`，左旧右新，前半素排，后半带泛光。1920×540，30 fps，272 帧。另有 `slow-32-66.mp4` 半速循环。18 条原始片段均为 960×540，30 fps，合计 2484 帧。ffprobe 检查数量和帧率，Chrome 按 1 倍速播放全片，getVideoPlaybackQuality 共报告 0 丢帧，见 `playback.json`。画面检查使用本机回放抽帧和事件附近密集帧。未上传视频。比较新旧两版时校验机位、帧率、双手和胸部挂点、所有飞行点及接触事件，素排、开特效、开泛光三组逐帧完全一致。

| 片名，不含 .mp4 | 帧范围，起点为 0 | 观察和测量 |
|---|---|---|
| old-wide、wide、old-fx、fx | 0–135 | 第 24 帧首发。第 46、57 帧目标 2 接触，第 63 帧目标 3 接触。第 135 帧已收势，状态光消失 |
| film、back、top | 0–135 | 跟进、反面与俯视再看完整动作。第 37 帧三枚飞行物在俯视下能分开读，反面可见中间演员受击后仰 |
| swap | 0–132 | ember 位于 (2.55, 0, −0.8)，第 51、56、61 帧接触目标 1 |
| lightPose、light | 0–129 | 第 18 帧跃起出手，脚与地面投影有明显间隔，第 37 帧落回支撑。第 42、49、57 帧接触 |
| heavyPose、heavy | 0–150 | 第 25 帧仍在聚气，第 39 帧首个出手采样，双掌前送。第 62、74、79 帧接触 |
| layers | 0–150 | 第 39–134 帧运行时双层并存。第 61 帧身侧小环与前方主轨迹可区分，主接触帧同 heavy |
| miss | 0–126 | 换位，射程 3.5 米，落点改为 (−0.75, 0, −2.6)，最终接触表为空 |
| bloom-old-fx、bloom-fx、bloom-film、bloom-layers | 前三条 0–135，末条 0–150 | 复查高质量渲染。第 44–47 帧逐帧看，首束在目标前方转成亮点，随后进入状态环，见 `46.png` |

## 修订和限制

- 第 0 帧旧版面部暗，试作近景树干与头顶相切。加暖色侧前补光、冷色背光，并把近景侧树外移 2 米。新版全身头部固定框的显示亮度中位数从 49.0 到 106.4，胸部从 31.4 到 70.0。保留衣料暗部和脚下阴影。第 0 帧中央纹章区域的第 95 与第 5 百分位差从 54.5 降到 26.4。
- 第 37 帧旧灯与飞行物争亮。移走中间高灯，树冠降亮，缩小外围叶灯，压暗石面边带和金线。开泛光时右上固定框超过 230 的像素从 247 降到 0，主飞行区域从 466 到 461，后者第 99 百分位从 237.6 到 238.0。详见 `values.json`。数值来自相同坐标 JPEG 的 8 位 RGB 加权灰度，框中也有背景，不能当作物理曝光或角色分割。
- 没有发现需要追查的深度、透明排序、闪烁或拖影异常，未抓 RenderDoc。第 46 帧首接触位置约为 (1.28, 1.39, 0.46) 米，属于技能范围触发，不代表皮肤接触。级别评估限于在场景中的可读性，没有更改动作、求解近身接触或校正鞋底。特效层级和角色读法来自样例参数，未修改公共特效、角色或声音代码。
- `wide` 软件渲染含 JPEG 读回均值约 298 ms/帧，`bloom-fx` 约 456 ms/帧。缓存原速播放通过，未测独显实时帧率。视频只含画面，工程音色参数可在宿主试听。固定布景不自动躲避任意自定义越界镜头。贴脚阴影是关节近似，石缝处存在小凹槽。材质使用 r183 的 onBeforeCompile 着色器块，升级 Three.js 需复查。预览工具依赖当前工作台的 review 接口与 View 成员。
