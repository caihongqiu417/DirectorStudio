# 演员 BVH 导出

**完成**，2026-12-13。入口 [index.mjs](index.mjs)，导出不需要第三方包。只读使用 `actors/final/{high,moved,jump}.json` 的已求解关节。交付目录为 `C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/actors/production/export/`，下称 OUT。每段有同名 `.bvh` 与 `.report.json`，另有 `test.txt` 和 `verify.txt`。

```js
import {exportBVH} from './MapStudio/physics/actors/export/index.mjs'
import {readBVH} from './MapStudio/physics/actors/motion.mjs'
const samples = take.actors.map(actor => actor.joints)
const text = exportBVH(samples, {fps:take.fps})
const decoded = readBVH(text, take.fps, 1)
```

## 接收端

- `exportBVH(samples, {fps=30, metersPerUnit=1, strict=false}={})` 返回文本。每帧为[演员说明](../README.md)中的 19 个世界关节，三元数字数组，右手 Y 上、米。每个输入帧对应一行，秒间隔 1/fps，首帧就是作品帧 0。根 OFFSET 为零，Hips 的 XYZ 是 Pelvis 绝对世界坐标，保留起点、高度和转身。子节点只有局部旋转，单位为度，按各自 CHANNELS 顺序相乘。
- BVH 不携带单位标记。默认交付为米，[项目读取器](../motion.mjs)须传第三参 1，默认值会乘上 CMU 换算系数。若要写厘米，传 `metersPerUnit:0.01`，读回时同样传 0.01。向现有默认读法供片可写 `metersPerUnit:0.0254/0.45`。这三种路径都有测试。
- [Unity 解析器](../../../../Assets/Runtime/BvhClip.cs)会反射 Z 和 X/Y 旋转角，导出不预翻转。[重定向层](../../../../Assets/Runtime/ActorMotionRetarget.cs)另按演员骨长缩放并处理入点。Hips、Spine、Spine1、Neck、Head、两侧 Arm、ForeArm、Hand、UpLeg、Leg、Foot 采用现有别名，另有两侧 ToeBase。原数据没有独立锁骨。下表只验证源骨架。
- [Blender BVH 导入](https://docs.blender.org/manual/en/latest/files/import_export/bvh.html)建议选择 Armature、Scale 1、Native、-Z Forward、Y Up、Update Scene FPS，Start Frame 1 对应作品帧 0。数字验证用了项目读取器与独立 Three.js FK，未启动 Blender 或 Unity，未做重定向、蒙皮或视频验收。

## 关节与旋转

- 骨盆和胸分别用左右股骨根、左右上臂根相对中心的方向定姿。两侧共线时借躯干定上方。LumbarPivot 与 Hips 同点，独立驱动 Spine，避免骨盆倾斜牵动整条脊柱。`jump` 的 Chest 与 Neck 全程同点，保留零 OFFSET。导入时保留同点关节。
- 三段的 Neck 到 Head 直距分别变化 3.7535、3.7535、1.7130 mm。以全段最大直距的 1.001 倍作为弧折总长，用等长两段和推算的 NeckMid 表示。每帧按半夹角 `acos(直距/总长)` 对称弯折，头部抵消辅助弯角。常长时省去 NeckMid。它的位置和弯曲方向是建模选择。裁剪重导可能改变辅助骨长与通道顺序。
- 单条方向不能确定轴扭转。首帧从参考轴取最小摆动，以后在父坐标系沿相邻方向作最小旋转，正反平行时半周转轴取确定的垂线。仅凭关节点无法恢复掌心朝向、前臂真实滚转、头部视线或脚趾屈伸。手和趾继承父朝向。五个 End Site 仅供显示，长为相应入骨的 30%。每关节在六个欧拉顺序中选全段最远离奇异点的一种，逐帧选择相邻等价解并展开整圈，锁定时沿用上帧末轴值。
- 空数组、无效采样率或单位直接报错。漏点、非有限值、维数不对、退化方向、骨长变化、同一分叉无法刚性匹配均抛出带零基帧号和关节名的异常。固定偏移容差 1e-7 m。除 Neck→Head 外不做变长拟合。该直距极差超过最大值的 5% 也拒绝，`strict:true` 连小幅变化也拒绝。不同帧数的单关节轨道需先对齐，缺口不会自动补帧。

## 实测

30 fps，1,110 帧，逐读取器比较 21,090 个世界点。误差为欧氏距离，单位 mm。独立验证由 Three.js BVHLoader 解析并读取 Float32 关键帧，归一化四元数，再用 Bone.updateMatrixWorld 递推世界位置。没有复用导出器的 FK 或名称映射。

| 片段 | 帧数 | 项目最大 | Three RMS / 最大 | 最大点与帧 | 根 / 双髋中点水平累计 m |
| --- | ---: | ---: | ---: | --- | ---: |
| high | 524 | 1.970e-7 | 0.00002773 / 0.00009071 | RightToes 255 | 4.413698 / 4.203290 |
| moved | 524 | 2.034e-7 | 0.00002744 / 0.00008769 | RightToes 255 | 4.336566 / 4.135775 |
| jump | 62 | 1.635e-7 | 0.00005682 / 0.00014513 | RightToes 3 | 4.986816 / 5.001676 |

双髋中点与上游 hipTravel.solved 逐段核对。报告的 `lengths` 给出每个原始骨段及整条躯干、双臂、双腿的输入与输出长度区间和误差。腿从 Pelvis 量至趾，臂从 Chest 量至手。Three 最大链长误差低于 0.000034 mm。`fixed` 单列所有实际 BVH 父子段，含辅助段，世界长度偏离 OFFSET 低于 0.000015 mm。

| 相邻帧峰值（度） | 局部四元数 | 世界四元数 | 单欧拉通道 |
| --- | --- | --- | --- |
| high | 13.42 左足 456 | 14.69 右足 233 | 12.72 左足 456 |
| moved | 11.48 左小腿 470 | 14.75 右足 233 | 11.33 右足 233 |
| jump | 39.78 左足 41 | 45.79 左足 41 | 37.20 左足 41 |

帧号表示相邻两帧中的后一帧。`jump` 第 40→41 帧输入左踝至趾的世界方向已转过 45.42°。报告 `turns.perBone` 可查所有局部、世界及通道峰值。60° 回归阈值仅用于这三个样本。未按阈值改写或滤波输入。各文件含来源及 BVH 的 SHA-256，重复导出逐字节相同。

## 复现

从仓库根运行 PowerShell，Node v24.13.0，验证读取项目已有的 three 0.183.2。复跑取 OUT 下新目录，脚本拒绝覆盖同名 BVH 和报告。

```powershell
$homeDir = 'C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/actors'
$out = "$homeDir/production/export/repeat-$(Get-Date -Format yyyyMMdd-HHmmss)"
New-Item -ItemType Directory -Path $out | Out-Null
$env:TEMP = $env:TMP = $env:MAP_DIST = $out
$env:PYTHONDONTWRITEBYTECODE = $env:OMP_NUM_THREADS = $env:OPENBLAS_NUM_THREADS = $env:UV_THREADPOOL_SIZE = '1'
$dir = 'MapStudio/physics/actors/export'
$nodeOptions = '--single-threaded','--v8-pool-size=1'
node @nodeOptions --test --test-isolation=none --test-concurrency=1 "$dir/export.test.mjs" | Tee-Object "$out/test.txt"
if ($LASTEXITCODE) { throw 'BVH tests failed' }
node @nodeOptions "$dir/verify.mjs" "$homeDir/final" $out | Tee-Object "$out/verify.txt"
if ($LASTEXITCODE) { throw 'BVH verification failed' }
```

7 项测试通过，覆盖两圈转身和根升降、分数帧率、单位、单帧、单独改左肘后仅左手移动且骨长不变、重合及反向、六种欧拉顺序与奇异点、缺失和不等长诊断。

## 来源与许可

- [HybrIK，Li 等，CVPR 2021](https://openaccess.thecvf.com/content/CVPR2021/papers/Li_HybrIK_A_Hybrid_Analytical-Neural_Inverse_Kinematics_Solution_for_3D_Human_CVPR_2021_paper.pdf) 说明关节坐标与摆动、扭转的可观测性。[威斯康星大学 BVH 格式说明](https://research.cs.wisc.edu/graphics/Courses/cs-838-1999/Jeff/BVH.html) 和 [Blender API](https://docs.blender.org/api/5.2/bpy.ops.import_anim.html) 用于核对层级、通道和坐标。论文和文档版权归各自作者。导出算法独立实现，无模型。
- [Three.js BVHLoader 源码](https://github.com/mrdoob/three.js/blob/r183/examples/jsm/loaders/BVHLoader.js) 与 [MIT 许可](https://github.com/mrdoob/three.js/blob/r183/LICENSE) 用于独立验证。未复制第三方源码或修改依赖。
- high、moved 源自 CMU 14_31，jump 源自项目 run_leap 的 CMU 49_04 片段。遵循 [CMU 数据条款](https://mocap.cs.cmu.edu/) 和[片库说明](../../../../Assets/StreamingAssets/Fight/来源与许可.md)，允许研究及随商业产品使用，禁止直接转售动作数据，包括转换格式。The data used in this project was obtained from mocap.cs.cmu.edu. The database was created with funding from NSF EIA-0196217.
