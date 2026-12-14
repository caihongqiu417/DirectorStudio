# 让移动的演员拨开挂布

以世界米、右手系、Y 向上、从零开始的作品帧工作。原生播放器的坐标转换沿用 terrain。挂点从 from 指向 to 为正。输入是可编辑排练 take 和一次完整演员表面采样。编辑只平移静态挂点与初始布面、替换该演员指定的布料碰撞体并加入端点轨。镜头、演员既有关键帧、刚体、水、其他演员均保留。

## 接线

```js
import {digest,propose} from './index.mjs'
import {fitMesh} from './envelope.mjs'
import {review} from './approve.mjs'
const stamp = await digest(take)
const skin = {stamp,actor,replace:oldColliderIds,capsules:fitMesh(grab)}
const request = {stamp,item,support:{from,to},distance,skin}
const trial = await propose(take,request)
// 主机按 run.mjs 求解完整布面，按 audit.py 复测每帧与每个线性区间，绑定校验值。
// load.mjs 的 loadStudy 展示了从本地可信记录组装 bundle 的过程。
const session = await review(take,bundle)
const preview = session.preview()
if (userConfirmed) {
  const copy = await session.confirm(currentTake,{...preview,confirm:true})
  // 另存 copy。再次 preview 和 confirm 可撤销，再次执行可重做。
} else session.discard(preview.id)
```

grab 提供 vertices(t)、triangles、meta.frames。每个三角形的三个索引从 0 开始，顶点顺序在全片保持一致。按照共享顶点的连通块拟合胶囊。第一帧的主轴用顶点权重随姿势传送，取整段最大半径并缩短两端，额外余量默认 0.1 毫米。这里按同一组 21 块排练网格验证。连成一整块的软蒙皮可能得到过大的包络，需先按身体部位拆分与复核。移动轨、演员改姿、换网格都需要重新测量。演员承担单向碰撞，接触并不会反推人体或自动改变表演。

接入层采用本地可信测量。摘要用于发现陈旧数据和错配，不充当第三方身份签名。review 只放行完整、确有触碰、挂点无偏移、求解未截断且实面检测全过的全身方案。返回独立副本，不保存到原文件。改动入口可复用，sample.mjs 和 extract.py 仅为本地排练桥接，要求静态水平横杆、给定演员骨架与单骨面。run.mjs 还保留改薄与仅校准手臂的反例。sweep.mjs 是手臂粗筛，不能用于放行。

## 两次真实排练

本地证据根为 ZaojingReview/CinePhysics-1213/core。使用同一造境场景的两条不同走位，24 帧每秒，各 124 帧，布半径维持 5 毫米。逐帧求最近三角形，再扫整段 123 个线性区间。报警按三角对和时间记录，含相交与未决，不能换算穿入深度。帧号从 0 开始。

| 走位 | 沿横杆移动 | 原位 / 仅移位 / 全身校准报警 | 求解器触碰帧 | 逐帧最近处 | 去掉挂点平移后与原布的最大差 / 末帧差 |
|---|---:|---|---|---|---|
| 第一条 | +190 毫米 | 0 / 214 / 0 | 32–36 | 第 34 帧左手 5.610 毫米 | 第 40 帧 280.041 / 0.499 毫米 |
| 第二条 | −25 毫米 | 936 / 859 / 0 | 24–27、29–46 | 第 31 帧右前臂 6.036 毫米 | 第 41 帧 226.902 / 0.898 毫米 |

第一条原位最近有 138.995 毫米，移到演员路径后才有可见拨动。仅校准手臂并把半径减到 1.5 毫米，整帧仍有间隙，34 到 35 帧之间有 12 条报警。第二条只校准手臂仍有 164 条报警，涉及躯干和腿。保持原位只做全身校准也能消除第二条的报警。模拟器的碰撞半径、求解残差和两块真实网格的距离是三个量。线性区间不覆盖帧间非线性蒙皮、布自交和其他物件。

从 MapStudio/physics 执行。先将环境中的 TEMP、TMP 和 MAP_DIST 放在专属证据根下，使用已有 Node、Python、NumPy、SciPy、.NET 10 与本地依赖。采样和求解都写新目录。重算时换成命令返回的文件夹。

```powershell
$env:DRAPE_HOME=$root
python -B core/grade/drape/extract.py "$root/project/recouplehost/native-72cu67mb" 0-before "$root/grade/drape"
python -B core/grade/drape/extract.py "$root/project/terrain/play-sptcxsj8" 0-before "$root/grade/drape"
node core/grade/drape/run.mjs "$root" mesh-tbh2_alu recouple/run-i7vPAD/original.take.json 0.19 skin
node core/grade/drape/run.mjs "$root" mesh-ga38s8qm portui/run-BkltDR/0-before.take.json -0.025 skin
python -B core/grade/drape/audit.py "$root/grade/drape/study-QEs98q" "$root/grade/drape/mesh-tbh2_alu"
python -B core/grade/drape/audit.py "$root/grade/drape/study-pK1w12" "$root/grade/drape/mesh-ga38s8qm"
node --test core/grade/drape/drape.test.mjs
```

证据位于 grade/drape/study-QEs98q/audit-ph7w73p6 与 grade/drape/study-pK1w12/audit-ox12n9d0 的每版 JSON。播放器复核见 [drapehost](../../project/drapehost/README.md)。参考 [XPBD 约束方法](https://matthias-research.github.io/pages/publications/XPBD.pdf)、[PositionBasedDynamics](https://github.com/InteractiveComputerGraphics/PositionBasedDynamics)、[Unity 布料与角色碰撞体](https://docs.unity3d.com/6000.0/Documentation/Manual/class-Cloth.html) 和 [Maya 预演回放](https://help.autodesk.com/cloudhelp/2024/ENU/Maya-Animation/files/GUID-1C6EDC8D-DA67-490E-81F1-1205336DEBD9.htm)。
