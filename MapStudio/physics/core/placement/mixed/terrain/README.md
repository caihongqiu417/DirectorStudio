# 长版走戏的足底与原始地形复核

只读 `long-f5Cq7s` 的原版和换位版，重播每帧，取左右脚跟、脚尖四点。以导演镜头当前骨架的脚跟球和脚尖球底部估计足底，半径分别为 45 和 20 毫米。地形来自原造境交换包的可见三角网格。没有改动作和地面。

| 实测项目，毫米 | 原版 | 沿 Z 轴偏移 0.75 米 |
| --- | ---: | ---: |
| 全部 496 点平底高度减真实地面高度 | −16.55 至 152.43 | −31.53 至 58.15 |
| 支撑期 194 点垂直间隙 | −15.64 至 138.53 | −21.29 至 48.57 |
| 支撑期平均绝对间隙 | 66.40 | 27.63 |
| 支撑期脚跟最大正间隙 | 134.85 | 48.57 |
| 支撑期脚尖最大正间隙 | 138.53 | 48.43 |
| 支撑期高出地面超过 10 毫米的点数 | 131 | 98 |
| 支撑期低于地面超过 10 毫米的点数 | 28 | 84 |

第 123 帧左脚尖下的平底高差最大。此时左脚在摆动，脚尖本来就高出平底 49.37 毫米。原版最大的支撑间隙出现在第 122 帧右脚尖。换位版出现在第 80 帧右脚跟。几何间隙为正表示离地，为负表示进入地形，不能据此断言蒙皮间隙或真实受力。

每版有 97 个单脚支撑帧。采用演员系统的满权重判定，要求 `touching` 为真，足底到水平代理的绝对间隙小于 3 毫米。每只脚再逐点检查，只有相应点也在该容差内才计入支撑估计。其余 218 个摆动点和 84 个过渡点单列。未承重且脚跟、脚尖均高出平底 3 毫米以上计为摆动。两脚同时满足这一条件的作品帧为 60–62 和 91–93，属于基于代理的离地估计。两版共 992 点都对应到已核验地形，忽略数为 0。

## 复用采样

```js
import {createFloorSampler} from './index.mjs'
const sample=createFloorSampler(scene,{up:.35,down:.65})
const hit=sample([x,soleY,z])
if(hit.valid) console.log(hit.point,hit.normal,hit.body,hit.surface,hit.gapY)
```

传入 [loadScene](../../../../scene/index.mjs) 的编译结果。右手系 Y 向上，位置与距离均为米。查询点向上 0.35 米至向下 0.65 米之间取最近的可走地面上表面，返回世界坐标、单位法线、几何摘要、表面编号及三角面索引。可传 `ids` 限定地面物件编号，或传 `frame` 使用指定场景采样。移动平台每帧需重新绑定。版本或几何不明、缺面、不同地面同高重叠和超出范围时返回 `valid:false` 与原因。完整工程复核还排除了非地形的地板与道路。此接口使用原始网格射线查询，未验证实时吞吐。

结果在 `C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/placement/mixed/terrain/run-5neew2/`。逐点数据 `original.json` 和 `moved.json` 按米保存。`gapY` 为估计足底至三角面垂直间隙，`normalGap` 为球心至命中面切平面的有符号距离减半径，`flatGap` 为足底至平底的间隙，`bedDelta` 为平底减地形高差。`report.json` 以毫米汇总，包含跳过样本的原因计数和越界、未知身份两项反例。`node-tests.txt` 记录斜坡、重叠面和缺失信息测试。

```powershell
$env:TEMP=$env:TMP="$HOME/Documents/ZaojingReview/CinePhysics-1213/core/placement/mixed/terrain"
node --test --test-concurrency=1 MapStudio/physics/core/placement/mixed/terrain/sampler.test.mjs
node MapStudio/physics/core/placement/mixed/terrain/check.mjs
```
