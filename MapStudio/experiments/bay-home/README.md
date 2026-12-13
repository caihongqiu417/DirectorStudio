# 听潮湾 · 等你来喝茶

这一版在独立目录里试了三件事。让人从沿海街道走进自己的小屋。让一桌茶点能单独添改、整组转向和靠边摆放。让用户在地面上点两下铺路，再对照和确认。

## 先看作品

交付根目录为 `C:/Users/26349/Documents/ZaojingReview/BayHome-1213/`。打开 `index.html` 可切换同机位日景、傍晚和其他保存视角。用公共工作台打开 `scene.zaojing` 并确认。公共工作台先显示最后保存的引航塔机位。在「环境 → 视角」可选 01 全景、02 庭院、03 茶桌、04 室内、05 步道、06 后墙、07 对岸、08 从屋内回望、09 桌面俯视、10 灯塔。

- `cover.jpg` 是实际视口全景。`process.jpg` 按行排了六次工程取景。`gallery/clay.jpg` 是同机位的白模。
- `play.mp4` 按设计时长播放沿水、进门和茶桌三个镜头。`walk.json` 留有足点、镜头、时刻与离线绘制耗时。每帧用公共 SDK 行走并以公共 Three.js 渲染器采样。无插帧、无生成视频增强、无角色表演。
- `interaction.mp4` 为试摆页浏览器实际操作，保留等待时间。`ui.json`、`ui-*.jpg`、`ui-added.zaojing`、`ui-restored.zaojing`、`ui-path.zaojing`、`ui-harbour.zaojing` 分别记录界面步骤和另存副本。
- `opening.jpg` 与 `workbench.jpg` 是公共工作台实际打开预览与确认后的画面。`reopened.zaojing` 为确认后保存的副本。`checks.json` 记录与原工程的结构对照和附件哈希复核。`audit.json` 记录建造阶段、路线、分组和原创模型清单。
- `drafts/` 中的分阶段工程可分别打开。`tea-card.zaojing` 可交给 minisets 作为一组小物使用。`transfer.zaojing` 在另一空工程中重新摆下这一组。

本次交付的 `scene.zaojing` 为 460297 字节，SHA-256 是 `B0BF5933EB02DCBA6FAE55FDA9DF1845D8CF99CBFB79121214D19B4BBC094E19`。重新建造时 minisets 新生成的小组编号会变，比较时请用同一次建造给出的原件与副本。

本次使用 Chrome 和 SwiftShader 的 CPU 路径。漫游 960 × 540、16 帧每秒、164 帧，离线耗时 1678.071 秒，成片 10.25 秒。操作实录 1440 × 900，屏幕出现 9 次更新，按实际时间重复静帧编码为 30 帧每秒，成片 19.57 秒。两段都在本机说明页按一倍速播到结尾，播放报告见 `report-check.json`。首轮固定机位每次重复绘制的原录屏见 `initial-ui.mp4`，保留 39.33 秒。两个录屏的操作停留时间不同，不能用总时长推算渲染加速比。

## 复现

在 MapStudio 根目录的 PowerShell 运行。建议另设空的 C 盘子目录复测，保留首轮证据。只需项目已有的 node_modules、Chrome、FFmpeg 和公共 data。服务只监听 127.0.0.1:48241。没有连接推理服务。

```powershell
$here = 'experiments/bay-home'
$out = 'C:/Users/26349/Documents/ZaojingReview/BayHome-1213/repro'
$env:TEMP = $env:TMP = "$out/tmp"
$env:MAP_DIST = "$out/dist"
$env:PATTERN_SOURCE = 'C:/Users/26349/Documents/ZaojingReview/pattern-ui03'
$env:TSX_DISABLE_CACHE = '1'
New-Item -Force -ItemType Directory -Path $env:TEMP | Out-Null
node --import tsx "$here/make.mjs"
node "$here/serve.mjs"
```

打开 [试摆页](http://127.0.0.1:48241/bay.html) 或 [独立构建的公共工作台](http://127.0.0.1:48241/)。试摆页选 03 可添杯、看原版、确认、撤销。选 09 后点「新铺」，在茶桌靠屋的一侧选两处空地。整组摆动前建议先点「近看」。每次只处理一个预览。确认后才可另存。原文件不会被更新。

另一个终端设相同的目录变量，顺序运行下列复测。若沿用已启动的本线服务，改源码后可运行 `node "$here/serve.mjs" --build`，无需重启。所有测试都使用一个无头浏览器，禁用硬件加速。请逐项运行。

```powershell
node node_modules/typescript/bin/tsc --strict --noEmit --skipLibCheck --module esnext --moduleResolution bundler --target es2022 "$here/edit.ts"
node "$here/review.mjs" public
node "$here/review.mjs" ui
node --import tsx "$here/verify.mjs"
$env:WIDTH = '1440'
node "$here/review.mjs" gallery
$env:WIDTH = '960'
node --import tsx "$here/review.mjs" walk-frames
node "$here/publish.mjs"
```

## 最小接入

`edit.ts` 只依赖 SDK 与只读的 minisets。长度为米，角度为度，右手系，Y 朝上，地面点写作 [X,Z]。以加载通过校验的工程和当前选中的小组成员为例。

```ts
import {Session} from '../../sdk/index.js'
import {openProject, saveProject} from '../../app/files.js'
import {carry, byEdge, addToTop, pave, pavingLine, exchange} from './edit.js'

const project = await openProject(file)
if (project.extensions?.size) throw Error('扩展工程请用公共工作台')
const session = new Session(project.world)
const verified = new Set(project.media.keys())
const group = session.world.nodes.find(n => n.id === selectedId)!.group
const p = carry(session, group, [0, 0], 30, verified)
showBoth(session.world, p.world)
if (await userAccepted()) session.approve(p.id)
else session.discard(p.id)
const blob = await saveProject(session.world, project.media)
```

- 复用宿主已建立的 Session 时不要再创建一个。把 `carry` 换成 `byEdge(session,group,verified,0.15)` 可贴边，换成 `addToTop(session,supportId,assetId)` 可添物，换成 `exchange(session,itemId,assetId)` 可替换。路面用 `pave(session,roadId,'paving')`，新路用 `pavingLine(session,start,end,0.88,'paving')`。撤销或重做的返回值同样先显示、再确认或丢弃。
- 传入的哈希只能来自已验证过文件内容的本地媒体。公开分组契约按 minisets 的组键识别。组内每个编号都保留，杯盘以 rest 绑定父物，不靠名字或图片判断。移动时重新计算整组落脚面。沿目标边作刚性平移，检查实际折线每段与各有向外框的最小距离。目标间距允许 1 厘米近似误差。拐角或障碍未通过时拒绝。贴边候选取 6 米内最近的六段道路、围栏或墙。路沿的几何参考是中心线加名义半宽，未计凸出的装饰。
- `pavingLine` 按两处可见落点铺贴地直线，采样左右路边与中心的水位，调用 SDK 双向试走。它不搜寻绕路，不能保证任意薄物体或任意坡度都无冲突。路面和桌面使用已有 SDK 表达，独立试摆页没有写入公共界面。普通组标签也不自动变成 minisets。
- `village.mjs` 是具体布景脚本和机位数据，`props.mjs` 是 17 种原创模型配方，`mesh.mjs` 把基础网格写成带线性色值的 GLB。内置资产沿用公共库，来源与许可见 MapStudio/data 下的 credits 及素材清单。工程内只嵌入自建模型。
- 从空白建造用 `make.mjs` 的 Session.propose 和 approve 分批脚本确认，结果不代表用户亲手完成或 AI 自动生成。`click.mjs` 是自动点击可操作 UI。`public.mjs` 只在测试时用 Playwright 时钟推进工作台必要的动画帧，避免持续绘制挤占打包。常规连续重绘下首次 180 秒和后续 480 秒另存测试超时，不能据此承诺低端机交互性能。
- 借鉴 [Holodeck 2.0 论文](https://arxiv.org/abs/2508.05899) 与 [布局仓库](https://github.com/bzx20/Holodeck2.0) 中把约束、布局和渲染分开检查的做法，以及 [Sucker Punch 关于自然环境构图的复盘](https://blog.playstation.com/2020/07/09/crafting-the-world-of-tsushima/) 中限制植被种类与色块的思路。未复用这些项目的场景、模型或角色。

## 实测与限制

- 公共世界格式为 zaojing/world@1。主作品 685 个节点、8 栋首层有门洞的房屋、10 个机位。只完整布置了玩家家里。邻居的楼上、海船、灯塔内部没有玩法或通行保证。书架层内的书是按层高摆放的独立物件，没有随书架搬动的绑定。
- 默认行人体积半径 0.28 米，高 1.75 米。原版和贴边铺路版各走四条路线、两个方向，终点容差 5 毫米。约 69.05 米沿水、40.99 米绕屋、11.86 米进门、9.85 米上码头。第一轮发现水桶、白桦和过近的礁石挡路，改了布景和搁放范围后重跑。
- 09 机位下点两处地面，预览并确认 2.031 米长、0.88 米宽的独立石路。另存再读取，原有 685 个节点均未变化。额外测试了反向铺设、横穿茶桌及下水被拒绝。桌上添杯后另存，撤销并确认再保存，恢复版与原工程逐项相同。
- 10 件茶点组投向两处空工程，位置和角度相反。原景正反转向、南移、贴边后校验每组 45 对距离及 675 个组外节点。拒绝锁定或入水。对 pattern-ui03 的 garden、valley 两个 128 节点工程在内存改路面再撤销，验证原始数据恢复。默认查交付目录同级的 pattern-ui03，另选复测目录时可以设置 PATTERN_SOURCE 指向该已有目录。
- 第一轮给视口冷启动和每次换原版均重新绘制，实际等待很长。试摆页后续缓存同一机位的最近两帧，只用于固定镜头对照。位置、工程或天空变化仍要重绘。本轮未做真人试玩，无法根据脚本点击推断玩家是否愿意持续搭建。远山、材质重复、硬边花箱与透光窗仍有提升空间。
