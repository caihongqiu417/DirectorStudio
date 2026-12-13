# 原创低模的蒙皮、布面与绳管测量

浏览器入口 [index.mjs](index.mjs) 只引用 [distance.mjs](distance.mjs) 和 [../contact.mjs](../contact.mjs)。无需安装包、读取角色文件或使用 GPU。所有几何来自程序构造的双人排练代理，未加载任何已有模型。审片结论与证据见 [STATUS.md](STATUS.md)。

## 在 cloth 目录接入

```js
import { createSystem } from './index.mjs'
import { blank, populate, sample, settings } from './takes.mjs'
import { skinActor, measureSkin } from './skin/index.mjs'

const project = populate(blank())
const shot = project.shots[0]
const system = createSystem(settings(shot))
for (let tick = 0; tick < shot.frames; tick++) {
  const frame = sample(shot, tick, project.fps)
  const { items } = system.step(frame).channels.cloth
  for (const actor of frame.actors) {
    const mesh = skinActor(actor)
    for (const item of items) {
      const report = measureSkin(mesh, item)
      console.log(tick, actor.id, item.id, report.minDistance, report.intersectingFaces)
    }
  }
}
```

- 输入采用 [takes.mjs](../takes.mjs) 的世界关节，右手系、Y 向上、米。每人需 Pelvis、Chest、Neck、Head 和 Left / Right 两侧的 UpperArm、Forearm、Hand、Thigh、Shin、Foot、Toes。缺失关节或零长骨会报错。为获得布绳状态，从 F0 依次调用求解器。蒙皮本身允许跳帧。
- `skinActor(actor)` 返回世界坐标三元组数组 `vertices`、零起点三角索引数组 `triangles` 和逐面字符串数组 `materials`。后两者只读且跨帧共享。每人 752 顶点、1428 面。材质有 torso、neck、face、hair 和两侧的 Sleeve、Cuff、Palm、Fingers、Thumb、Leg、Boot。Palm 指完整的半指手套掌部，含手背。四个露指各有独立几何，共用 Fingers 材质，拇指另计。
- 在固定中立姿势构造截面和封口，给每个顶点分配归一化骨权重。预存每个影响的逆绑定局部坐标，逐帧计算 `Σ wᵢ Gᵢ(t) Bᵢ⁻¹ v`。肩、肘、腕、髋、膝和脊柱周围混合相邻骨。用肩线与脊柱定朝向，沿段长适配肢体。Hand 解释为掌心，前臂的最短弧转动带动掌骨，手指固定微曲。输入没有独立旋腕、指骨或抓握动作。近乎完全反向的肢体有转轴歧义，大角度关节可能出现线性混合收缩。外壳按部件封口，未做全身布尔并集或自碰撞。
- `measureSkin(mesh,item)` 直接接受 step 的完整单项。旧 [record.mjs](../record.mjs) 的压缩帧只含顶点等部分字段，需要从配置恢复 kind、triangles 和 radius。绳半径省略时先取求解器输出的实际值。输入网格需非空、三元组有限、面索引有效并且材质数和面数相同。

## 读数

| 字段 | 解释 |
|---|---|
| minDistance | 蒙皮面到布面或单段圆头绳管外壁的最小距离，单位 m。相切或相交记 0 |
| minClearance | 布为未吸附到 0 的三角形间距。绳为最小轴距减半径，负值代表有蒙皮点落入段内 |
| intersectingFaces | 与对方表面相交或相切的蒙皮三角形数，按蒙皮面去重 |
| intersectingPairs、pairs | 相交对数及全部 [蒙皮面编号, 布面或绳段编号]，绳段 i 连接点 i 与 i+1 |
| insideFaces | 至少部分落入绳段内部的蒙皮面数，含跨过管壁的面。零厚布为 0 |
| nearest | 一对最近面编号 skinFace、itemFace，世界位置 skinPoint、itemPoint 及 distance。总读数附 material，正半径绳另附对应轴段参数 axisT |
| materials | 例如 `report.materials.RightCuff`。逐材质保留距离、最近点和计数，配对列表集中在总读数 |

对两组面建立包围盒树，按下界从近到远遍历。每种材质分别收紧上界，保留所有可能接触的面。布按零厚渲染三角形计算，检查双向边穿面、点投影和九对边距。求解器的布碰撞厚度另留在物理输出中。绳采用有限轴段，计算面上最小轴距和三个顶点的最大轴距。若跨越半径，二分求管壁上的见证点。整个面包在同一段内时，管壁间距可为正，需同时看 insideFaces。绳段接头处按每段的圆头外壁分别核查，重叠的内部端帽可能计入，不做整绳外壳的布尔并集。相交数值容差 1e-9 m，退化三角形按边处理，面法线长度平方小于等于 1e-24 m⁴ 时也走此路径。仅测帧末几何，无法由此得出两帧间连续碰撞、穿透深度或抓握力。

## 可选的外部系绳点

`glovePin(actor, 'LeftHand', radius, clearance = 0.0001)` 返回手套背侧虚拟关节的世界位置。右手传 RightHand。取掌心向指端 12 mm 的手背顶点，沿相邻两段外法向的角平分线推出绳半径与装配间隙。只适配本低模。下面给 line 样本的两个锚点使用，保留原始绳顶点以锁定原长，F0 开始由求解器将端点拉到新锚点。

```js
import { glovePin } from './skin/index.mjs'

const line = project.shots[1]
const config = settings(line)
const rope = config.items[0]
const mounts = rope.pins.map(pin => {
  const hand = pin.joint
  pin.joint = hand + 'GlovePin'
  return { hand, ...pin }
})
const solver = createSystem(config)
for (let i = 0; i < line.frames; i++) {
  const frame = sample(line, i, project.fps)
  for (const { actor, hand, joint } of mounts) {
    const a = frame.actors.find(v => v.id === actor)
    a.joints[joint] = glovePin(a, hand, rope.radius)
  }
  const out = solver.step(frame)
}
```

该预览会改变绳端位置和松紧，主线可自行选择。没有把外部系点应用到共享项目，也没有给原动作补造闭指或松手。

## 复现

从仓库根目录执行。运行脚本使用 Node 24、FFmpeg、FFprobe 和本机 Consolas 字体。后两条使用已留在审片目录的辅助脚本重做解码核查和同机位并排片。每次重做会更新该目录同名产物。

```powershell
$env:MAP_DIST = 'C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/cloth/v2/skin'
New-Item -ItemType Directory -Force -Path $env:MAP_DIST
$env:TEMP=$env:MAP_DIST
$env:TMP=$env:MAP_DIST
$env:PYTHONDONTWRITEBYTECODE='1'
$env:UV_THREADPOOL_SIZE='1'
$env:OMP_NUM_THREADS='1'
$env:CUDA_VISIBLE_DEVICES='-1'
Set-Location MapStudio/physics/cloth/skin
node --single-threaded --test --test-isolation=none --test-concurrency=1 test.mjs
node --single-threaded review.mjs
node --single-threaded playblast.mjs
node --single-threaded "$env:MAP_DIST/replay.mjs"
node --single-threaded "$env:MAP_DIST/compare.mjs"
```

[review.mjs](review.mjs) 从 blank 开始，程序化生成 original、preview、edited 和 alternate 的可编辑 JSON 副本。修改 edited.json 可另存为同目录 trial.json，执行 `node --single-threaded review.mjs trial` 及 `node --single-threaded playblast.mjs trial-panel trial-line`。gloveClearance 是本审片脚本解释的可选字段，删除即恢复掌心固定。共享求解器和工作台未增加该字段。轨迹文件含完整每帧输入和道具顶点，蒙皮通过同帧 actor 重建。*-surface.json 按 tick、actors、items 记录全量读数和面号，*-summary.json 按人、道具、材质列最小值和帧号，SHA-256 覆盖表面报告。

## 方法与许可

- [Kavan 等，Skinning with Dual Quaternions，2007](https://users.cs.utah.edu/~ladislav/kavan07skinning/kavan07skinning.pdf) 比较线性混合的形变和局限。本模块使用论文讨论的 LBS 基线。[Khronos 关于逆绑定和权重的说明](https://github.khronos.org/glTF-Tutorials/gltfTutorial/gltfTutorial_020_Skins.html) 用于核对变换顺序。[Unity BakeMesh](https://docs.unity3d.com/kr/current/ScriptReference/SkinnedMeshRenderer.BakeMesh.html) 用于核对 CPU 蒙皮快照和坐标空间，本模块输出世界坐标。
- [Bridson、Fedkiw、Anderson，2002](https://graphics.stanford.edu/papers/cloth-sig02/cloth.pdf) 中的点面、边边及薄布接触问题用于选择检测特征。仅检查离散帧，未实现论文的连续碰撞求解。
- 对照 [David Eberly 的 Geometric Tools 三角形距离查询](https://github.com/davideberly/GeometricTools/blob/master/GTE/Mathematics/DistTriangle3Triangle3.h)，原项目版权 © 1998–2026，采用 [Boost Software License 1.0](https://www.boost.org/LICENSE_1_0.txt)。采用本仓段面查询另算最近点，未复制或分发该库。
- 审片参考 [David Tart 的逐帧问题记录](https://content.animationmentor.com/pdfs/AnimationMentor_TipsTricks_EveryAnimator.pdf#page=45)、[Maya Playblast](https://help.autodesk.com/cloudhelp/2024/ENU/Maya-Animation/files/GUID-1C6EDC8D-DA67-490E-81F1-1205336DEBD9.htm) 和 [Epic Rewind Debugger](https://dev.epicgames.com/documentation/en-us/unreal-engine/animation-rewind-debugger-in-unreal-engine)。论文、教程和厂商文档仅供方法参考，版权归各自作者和权利人。本目录未附外部文献、代码、模型、字体或工具二进制。
