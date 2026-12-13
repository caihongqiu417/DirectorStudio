# 把平底步态放回原地形

[原走位对照](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/placement/mixed/terrain/view/run-QoidwW/original.mp4) · [沿 Z 移动 75 厘米](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/placement/mixed/terrain/view/run-QoidwW/moved.mp4) · [工程和数值](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/grade/run-zmlK6i/report.json) · [四镜头入口](../studio/ENSEMBLE.md)

先在[原始测量](../placement/mixed/terrain/README.md)中复现平底与坡面的偏差。第 122 帧右脚承重时，脚尖在真实地形上方 138.53 毫米。左脚此刻正在摆动，保留它的抬脚动作。地面探针从脚跟和脚尖球心竖直向下，分别扣除 45 与 20 毫米半径。测量单位为毫米，间隙为正表示高于地形。代理球心和脚底的竖直距离无法代表最终鞋面相交、坡面法向间隙或真实受力。

## 实测

| 每段 124 帧，24 fps | 原走位 | 换位 |
| --- | ---: | ---: |
| 支撑点数 | 194 | 194 |
| 调整前平均绝对间隙 | 66.40 | 27.63 |
| 调整前最大离地 | 138.53 | 48.57 |
| 调整后最大绝对间隙 | <0.001 | <0.001 |
| 连续支撑帧内相邻采样最大水平漂移 | <0.001 | <0.001 |
| 三段腿和脚掌长度的最大变化 | <0.001 | <0.001 |
| 骨盆下调最多 | 137.80 | 48.97 |
| 调整前后膝关节单帧最大位移 | 98.70 → 96.93 | 98.70 → 101.56 |
| 相对骨盆的膝关节单帧位移向量变化最大值 | 39.59 | 33.71 |

两版支撑锚点在原平底动画中已经稳定。这里检验贴坡有没有带来额外滑动。统计按原轨道的触地满权重区间，每版脚跟和脚尖合计 178 个连续帧差。没有拿腾空点做贴地目标。膝关节轨迹相对原表演有变化，导演仍需看完整步态再决定是否采用。

首次使用逐三角面搜索，单次拟合两版分别 15.36 秒、12.72 秒。[同一台机器的首次测量](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/grade/run-ryJQ7q/report.json)包含射线查询。新版本按世界 XZ 分格，首次原走位 96.55 毫秒，复用索引重算两版分别 15.17 和 7.17 毫秒。两版所有位置与原慢速实现逐字节相同。独立用完整几何复查调整前后 1,984 次查询，命中的原面号、重心坐标、法线和距离等字段逐项相同。以上单次耗时不含加载、原表演求解、独立复核、视频或引擎绘制。

## 最少调用

从 `MapStudio/physics` 运行。传入场景 SDK 的只读场景、同版完整工程和演员编号。拟合按世界米制位置、Y 向上计算，源轨保持不变。

```js
import {createSession} from './index.mjs'
import {createIndexedFloor} from './core/grade/cells.mjs'
import {walkingPreview} from './core/grade/preview.mjs'

export function stageWalk(scene,take,actorId){
  const sample=createIndexedFloor(scene)
  const {before,after}=walkingPreview(take,actorId,{revision:scene.revision,sample})
  const session=createSession(before)
  return {session,draft:session.propose(after)}
}
```

- 调用方检查预览后再执行 `session.approve(draft.id)`，后续撤销仍需确认。独立工程仅含姿势关节位置。支持多帧率的缓坡行走。未验证陡坡、台阶、动态地面、蹲坐和双人牵引。支撑轨缺失、同时存在手撑或座具、表面身份不明、落点超出求解范围时终止该次试拍。地形或走位变化后重新取样。
- [拟合](index.mjs)保留原水平脚跟位置、足长和双腿长度。先对承重点求目标高度，再解脚尖沿原朝向的交点。摆动时逐渐释放脚尖约束。第一轮把抬起的脚也按两个点同时固定，遇到接近竖直的脚掌就要求长度增加，现已加用例覆盖。骨盆在腿长容许范围内沿时间平滑，膝关节用两段长度解析求解。参考 [Kovar 等人的脚滑清理研究](https://research.cs.wisc.edu/graphics/Papers/Gleicher/Mocap/cleanup.pdf) 与 [Simple Two Joint IK](https://theorangeduck.com/page/simple-two-joint)。
- [空间索引](cells.mjs)只缩小射线待测三角面范围，精确命中仍调用场景层的 `surfaceQuery`。原始地形采用静态快照。索引过大退回完整查询。独立包保留该片段附近的 468 个三角面和来源编号，运行 `node inspect.mjs` 能重算两条完整走位。包中平底主镜头仍负责验证挡板、箱子、水和布料。地形测试没有改动物件的碰撞空间或最终蒙皮，也没有把坡面骨架暗中写进其他镜头。

## 复测

```powershell
$c="$HOME/Documents/ZaojingReview/CinePhysics-1213/core"
$env:TEMP=$env:TMP="$c/tmp"
$env:MAP_DIST="$c/dist"
node --test core/grade/grade.test.mjs
node core/grade/run.mjs "$c/ensemble02"
```

第二条会创建新的 `grade/run-*`。用[实景对照脚本](../placement/mixed/terrain/view/README.md)生成原速片和独立距离表。当前[视频核验](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/placement/mixed/terrain/view/run-QoidwW/verification.json)基于索引优化前同一字节序列的帧数据。
