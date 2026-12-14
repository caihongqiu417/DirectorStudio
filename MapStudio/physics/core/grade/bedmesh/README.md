# 直接用造境地表三角面求解刚体

用于排练诊断。角色、地表、箱子、水面与原有求解器分离，切换地面表示时保持同一条 147 帧动作和已有物件编号。沿用原工程每秒 24 帧、每秒 192 个物理子步，右手世界米、Y 向上。新增碰撞体仅用于本地替换后端，不能交给普通后端或直接批准为成片。

## 接线

```js
import {createTake} from '../../../index.mjs'
import {surfaceTake} from './index.mjs'
import {backend} from './solve.mjs'

const trial = surfaceTake(take,{bodyId,edgeMode:'fixed'})
const timeline = createTake(trial,{rigid:backend})
try {
  const frame = timeline.at(tick)
} finally {
  timeline.dispose()
}
```

surfaceTake 克隆原始工程。只允许标记为 floor、单位缩放、世界坐标、单一图元的静态地面。必须对应成组 ground 小盒且没有分块材料覆盖。原始渲染图元的 SHA-256、索引、顶点和退化面均在创建前检查。若输入来自其他坐标系，先由接入方转换摘取网格。保留全部原面，包括道路可见的外沿。只替换该地面在刚体层的代理，不修改场景层选取和可见地面。

bedBackend(R,config) 供注入其他观测器。它在刚体创建时按已校验的顺序拦截单个静态碰撞体，以原生三角网注册。临时描述符不会注册到物理世界。几何和模式均计入缓存摘要。旧后端读到 bedmesh 会拒绝打开。raw 为原三角网，fixed 额外开启内部边处理，boxes 为原近似。参考 [Rapier 的 TriMeshFlags](https://rapier.rs/javascript3d/enums/TriMeshFlags.html) 和 [JS 变更说明](https://github.com/dimforge/rapier.js/blob/master/CHANGELOG.md)。内部边标志不能解决演员全段约束和脚掌驱动。

## 实测与反例

本地根目录为 ZaojingReview/CinePhysics-1213/core。在 MapStudio/physics 执行，输出均生成独立新目录。

```powershell
node --v8-pool-size=1 core/grade/bedmesh/run.mjs "$root/grade" sustain/run-5Ra6I6
node --v8-pool-size=1 core/grade/bedmesh/run.mjs "$root/grade" clearance/run-8nZMiL
$env:BED_HOME=$root
node --test core/grade/bedmesh/bedmesh.test.mjs
```

封存的两个结果在 grade/bedmesh/run-ECYe0U 和 run-ByBZC0。各自包含正向、反向换位，三种地面共六份可编辑工程。固定鞋形和跟随参数，组内只变刚体地面。run-3X98p3、run-Rml1U1 是未增加地面合力读取时的对照，十二份逐步轨、受力和整帧轨与追加观测后相同。各版均保留实际箱心和旋转，报告的箱移是首尾水平净位移。

| 输入 | 小盒 | 原三角网 | 内部边处理 |
|---|---:|---:|---:|
| 初始走位 | 223.75 毫米 | 394.74 毫米 | 804.41 毫米 |
| 初始反向 | 1154.65 毫米 | 1368.95 毫米 | 1694.67 毫米 |
| 已校准脚尖 | 231.64 毫米 | 139.88 毫米 | 807.18 毫米 |
| 已校准脚尖反向 | 1712.16 毫米 | 1618.12 毫米 | 1623.61 毫米 |

记录含两种不同的接触数据。steps 保存箱体和逐点正冲量。response 单独启用地面与箱子的接触力事件，用合力除以步频求冲量，世界轴分量单位为牛顿秒。初始正向 fixed 的 1176 个子步中有 1142 步报告地面合力，逐点读口却没有返回求解点。此时 side 记为 null，不能据此宣称没有侧向碰撞。箱体虽位移变大，仍需复核地面、足底和身体全段。

[独立复测](../../project/bedcheck/README.md) 关闭演员与箱体这一对碰撞后，初始正向 fixed 的箱子自滑 21.17 毫米。开碰撞后第 119.25 帧右大腿穿箱 22.823 毫米。已校准脚尖的 fixed 第 77.875 到 95 帧有 138 个子步达到 1 毫米联合条件，第 119.375 帧大腿仍穿入 22.126 毫米，箱地在第 81 帧达到 2.172 毫米垂直重叠。原三角网版的同一组脚尖甚至没有通过 5 毫米联合条件的时段。走位、地面拼缝和接触时序相互影响，不能只按推得远或短时通过决定采用。
