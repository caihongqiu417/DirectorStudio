# 场景接入与接触标注

从造境、导演片场和已有宿主导入通道读出布景。按作品帧输出道具世界位姿、网格、表面、子碰撞体、锚点、交接意图及烘焙事件。所有修改存为独立覆盖层。实测、误差、样本和视频见 [STATUS.md](STATUS.md)。

## 接入

本机 Node 24.13，直接使用 MapStudio 已有的 three 0.183.2 数学类和 fflate 0.8.2。读取原始造境工程时还需要已有的 dist/sdk，或传入带 readWorld、compile、supportSurfaces 的兼容 sdk。无需图形上下文。以下从仓库根运行。

```js
import {loadScene, sampleScene, surfaceQuery, suggestAnchor, makeLayer, createSystem,
        rigidInputs, replay, sceneJSON} from './MapStudio/physics/scene/index.mjs'

const scene = await loadScene('Tools/Verification/PropRecast/青釉杯·双人交接.directorpack')
const cue = scene.interactions.find(x => x.kind === 'handoff')
const before = sampleScene(scene, cue.tick)
const prop = before.bodies.find(b => b.id === cue.body)
const grip = prop.anchors.find(a => a.id === cue.giver.anchor)
const witness = surfaceQuery(scene, prop, {point:grip.position})
const point = grip.position.map((x,i) => x + (i === 1 ? .008 : 0))
const candidate = suggestAnchor(scene, prop, grip.id, {point, maxDistance:.03})
if (!candidate) throw Error('邻域内无可用三角面')
const layer = makeLayer(scene,[{
  id:prop.id, anchors:[candidate.anchor], material:{name:'试验材料',friction:.52,restitution:.08}
}])
const preview = sampleScene(scene,cue.tick,layer)
const undo = sampleScene(scene,cue.tick,makeLayer(scene))
const system = createSystem({scene,layer})
const checkpoint = system.snapshot()
const output = system.step({tick:cue.tick,dt:1/scene.fps,time:cue.tick/scene.fps,bodies:[],actors:[],events:[]})
system.restore(checkpoint)
const rigid = rigidInputs(output)
const lines = [...replay(scene,{start:22,end:27,host:'unreal',layer})].map(v=>JSON.stringify(v))
const portable = JSON.parse(sceneJSON(scene))
```

- `loadScene(path, {fps, catalog, sdk, exchangePath})` 异步读本地路径，输出可序列化 `cine/scene@1`。同一份场景按只读数据共享。每个系统持有自己的覆盖层和游标，快照校验版本、帧率、覆盖层与外部驱动名单。按零基绝对帧求值，不依赖上一帧。帧区间左闭右开，片场帧率以工程为准，静态地图默认 24 fps。
- `sampleScene(scene,tick,layer?,liveBodies?)` 返回 tick、time、bodies、events 和 channels.scene。系统的 step 只返回后三项。宿主可合并同 ID 的 body 字段，再交下游。演员不在这里求解。要使用交接时的最终道具位姿，给 createSystem 传 `liveIds:[prop.id]` 并逐帧提供相应 body，或传 sampleScene 第四参数。未提供的帧使用工程记录。在连续表演中应持续供样以免跳回摆放位置。
- `body.poseSource` 为 placement、motion、bake 或 host。motion 按片场的 Hold、Smooth、Bezier、线性和欧拉圈数求值。bake 优先并在末帧后保持，保留输入签名与原命中，不重新验证 PhysX、角色路径或重烘焙。修改物理参数后历史命中仍属原片。terrainFollow、已烘焙布料等另给警告。内置布景、角色骨骼与最终蒙皮需由相应运行时提供。
- `body.anchors` 包含局部 local、normal 及世界 position、worldNormal。局部坐标未乘物件缩放。命名掌面点优先于交接的 rawLocal，实例接点优先于 GLB 的 SOCKET_ 节点。拼装接点单列 join，承托中心单列 support。场地标记单列 markers。交接和触碰时间窗属于导演意图。可把 `sceneGrips(body, output.channels.scene.interactions)` 交给相邻抓握模块。
- `surfaceQuery(scene, body, {point, direction?, maxDistance?})` 有方向时双面射线取首面，无方向时按世界距离取最近点。返回 distance、point、normal、barycentric、geometry 哈希、primitive、face、material 和 body，找不到返回 null。按 `scene.meshes[geometry].primitives[primitive]` 回查原 node、mesh、index，face 为该图元内零基三角序号。镜像节点已交换索引并记 mirrored。距离无符号，不代表穿透深度。`firstSurface(scene,sample,query)` 在启用碰撞的网格中查询。计算按三角面遍历，适合同一小件接触复核与离线地面采样。
- `suggestAnchor` 将命中点和面法线转回道具局部坐标，连同 witness 返回。覆盖层格式为 `{format:'cine/scene-edits@1',base:scene.revision,edits:[...]}`。每个 ID 最多一项，可改 anchors、mass、material、collision 和 proxies。锚点按 ID 合并，基础代理整体替换，例如 `[{kind:'box',local:[0,.3,0],size:[.8,.6,.5]}]`。size 是缩放前全长，sphere 半径取缩放后最大边的一半。恢复旧层或空层即可撤销，跨版本拒用。HTML 面板编辑已有局部接点，手动偏移不会自动吸附，确认后才可下载。法线再校准使用 suggestAnchor。
- `rigidInputs` 把基础盒和球变回同一刚体下的局部 shapes，保留偏心、转角及材料。默认静态或运动学，参与自由模拟需由宿主指定 dynamic、质量和初速度，按需重建缩放变化的形体。缺少基础形体、网格地面、圆柱等列入 skipped，避免替换成封住通道的大盒。地图障碍按对象保留全部分段，world 空间只变换一次。
- GLB 的 PBR 粗糙度、金属度及片场 finishes 只作外观记录。物理摩擦与恢复系数均无量纲，默认 null 表示源文件未给出，求解器可用自己的缺省值。显式 friction ≥ 0，restitution 在 [0,1]，mass > 0 kg。材料以图元材质槽追溯，物理修正当前作用于整个实例。

## 四种输入与坐标

| 数据 | 位置转到内部 | 四元数转到内部 xyzw | 缩放 |
|---|---|---|---|
| 造境 SDK、GLB、内部 | x,y,z 米，右手 Y 向上 | x,y,z,w | x,y,z |
| Unity、片场 | −x,y,z 米 | x,−y,−z,w | x,y,z |
| UE 造境 Interchange | x,z,y 各除 100，输入厘米 | −x,−z,−y,w | x,z,y |

旋转在局部缩放后应用，再加世界平移。法线用逆转置重归一。片场欧拉输入是度，先 Z 再 X 再 Y，内部角度用弧度。秒、m/s、rad/s、kg。UE 表中映射与仓库导入脚本成对使用。反向用 `hostPose('unreal',body,true)`。回放的 hostBodies 只转换对象 TRS，锚点、物理数据和事件保留内部坐标。

1. 造境支持 `.zaojing`、world.json、交换目录、manifest.json、交换 ZIP。原工程调用 SDK 求值放置、散布、承托和分段障碍，扩展层与原始媒体不作渲染。指定同版 exchangePath 时校验 world.json 的 SHA-256、身份和 TRS，合并实际网格及玩法标记。仅用含附件的交换目录或 ZIP 也可独立工作。只读导出器 [exchange.ts](../../renderer/exchange.ts)、[compiler.ts](../../sdk/compiler.ts)、[rest.ts](../../sdk/rest.ts) 为字段来源。
2. 片场支持 `.director` 连同 Models，及 `.directorpack` 内嵌档案。包内对实际读入的条目校验 package.sha256，按内容哈希取 GLB。造境转换包优先使用 Credits/ZaojingStage.txt，过期声明拒用。内置程序道具没有内嵌网格时可给 catalog，以资产键提供本地米制 bounds.min、bounds.max 和 anchors。示例数据仅在 review.mjs，取自 Assets/Art 的 StageProps.cs、ModularScenery.cs、PropSockets.cs。行为对照 Assets/Runtime 下 PropAnimation、PropPhysics、StagePlayback.HandGrip 和 ActorContact。
3. Unity 用 `bindHost(scene,unityLayout(text))` 读取 [ZaojingImport](../../adapters/unity/Editor/ZaojingImport.cs) 保存的 Layout.unity 文本。按 ZaojingItem、源 ID 和 meshSha256 绑定原交换几何，递归组合父级 TRS。只读生成器的字段子集，不解释任意预制体修改、被替换的子网格或运行时脚本。剪切和不支持的障碍变比会报错。
4. Unreal 用 [unreal_export.py](unreal_export.py) 内的 export_placement(path) 在已载入地图的 UE Python 环境中另存新 JSON。采集 [import_zaojing.py](../../adapters/unreal/import_zaojing.py) 留下的标签、世界 TRS、网格路径和碰撞配置。通过 `bindHost(scene,recordsDocument)` 绑定。UE 路径中的摘要前 16 位只校验来源线索，实际几何仍取原交换 GLB。未解包 .umap，也没有读取任意引擎碰撞烹饪结果。

支持未压缩、内嵌单缓冲的静态 GLB 2.0 三角面，含层级矩阵、交错 accessor、无索引或 8/16/32 位索引。拒绝稀疏、蒙皮、变形目标、Draco、meshopt 和 GPU 实例扩展。单文件与 ZIP 入选条目解压合计分别限 384 MiB，每个 GLB 限 3200 万个位置和索引标量。只读有本地使用权限的工程，证据和导出的几何受原素材许可约束。

## 本机复测与导出

```powershell
$root="$HOME/Documents/ZaojingReview"
$env:TEMP=$env:TMP=$env:MAP_DIST="$root/CinePhysics-1213/scene"
$env:PYTHONDONTWRITEBYTECODE='1'
$src='MapStudio/physics/scene'
node --test --test-concurrency=1 "$src/scene.test.mjs"
node "$src/review.mjs" "$root/engines"
$review=(Get-ChildItem -Directory "$env:MAP_DIST/review-*" | Sort-Object LastWriteTime -Descending | Select-Object -First 1).FullName
python -B -X utf8 "$src/capture.py" $review
node "$src/export.mjs" "Tools/Verification/PropRecast/青釉杯·双人交接.directorpack" --layer "$review/take2.edited.json" --preview keepsake --host unreal
node "$src/export.mjs" "$root/hall-walk-v2/restored.zaojing" --exchange "$root/engines/hall-v2/exchange" --host unity
```

review.mjs 省略 engines 参数可只复测片场工程，需仓库中的 Evidence/PropRecastVerified 现场读数。capture.py 只访问本地预览，使用现有 Python Playwright、Chrome 和 FFmpeg，禁用 GPU。每次在 MAP_DIST 下新建输出，不覆盖工程。export.mjs 另可加 --layout Layout.unity 或宿主 JSON、--catalog catalog.json。输出 scene.json、layer.json、frames.ndjson 和可选 preview.html。首行为来源和时钟，余下每行一帧。可用 `replay(scene,{liveAt:tick=>[body]})` 接入已求值动作，命令行默认仅采工程轨道。查看实际交接请使用 review 的两份 HTML。

## 方法和许可

- 参考 [Ho、Komura 与 Tai 的近身交互论文](https://doi.org/10.1145/1778765.1778770) 将交互目标与表面关系单独保存，本线没有移植论文求解器。审片参考 [David Tart](https://content.animationmentor.com/pdfs/AnimationMentor_TipsTricks_EveryAnimator.pdf#page=45)、[Maya Playblast](https://help.autodesk.com/cloudhelp/2024/ENU/Maya-Animation/files/GUID-1C6EDC8D-DA67-490E-81F1-1205336DEBD9.htm) 与 [Epic Rewind Debugger](https://dev.epicgames.com/documentation/en-us/unreal-engine/animation-rewind-debugger-in-unreal-engine)。作者或出版方保留版权。
- [Khronos glTF 2.0](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html)、[Unity Euler](https://docs.unity3d.com/6000.0/Documentation/ScriptReference/Quaternion.Euler.html) 与 [Epic 坐标说明](https://dev.epicgames.com/documentation/en-us/unreal-engine/coordinate-system-and-spaces-in-unreal-engine) 仅作规范参考，沿用各站原授权。
- 数学与几何使用 [three.js Triangle](https://github.com/mrdoob/three.js/blob/dev/src/math/Triangle.js)，交错步长对照 [GLTFLoader](https://github.com/mrdoob/three.js/blob/dev/examples/jsm/loaders/GLTFLoader.js)，[three.js 为 MIT](https://github.com/mrdoob/three.js/blob/dev/LICENSE)。ZIP 解包使用 [fflate，MIT](https://github.com/101arrowz/fflate)。未复制外部源码，未安装或重新分发依赖。
