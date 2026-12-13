# 贴坡步行与浅滩道具联动

工作台分别打开 `~/Documents/ZaojingReview/CinePhysics-1213/core/grade/live/run-mSQ33f/dock.original.take.json` 与同目录的 `dock.moved.take.json`。两版均为 124 帧、每秒 24 帧，演员沿 Z 轴相差 0.75 米。原始造境工程、源镜头、工作台和刚体后端均未改动。

两版同机位[原速对照](~/Documents/ZaojingReview/CinePhysics-1213/core/grade/live/film-9ydqQe/live.mp4)和[复拍说明](FILM.md)。换位版只在第 9 至 26 帧、第 31 至 40 帧碰箱。中间有四帧分离。

## 现场结果

- 原版第 13 帧起推动挡板，最终转到 91.8°。第 25 至 45 帧触布。换位后挡板和布带均未碰到，改为第 9 至 40 帧之间共 28 帧推箱。平底对照的首次碰箱在第 8 帧。换地面会改变后续接触。
- 两版演员均有 124 帧触水。周转箱分别有 117 和 110 帧触水。波峰最大约 20.17、18.18 毫米。换位版的解算脚跟在第 25 帧离动作目标 25.18 毫米。将箱子沿 X 移开 1.45 米、保持同一骨架与地面后，同帧同脚偏差降至 0.045 毫米，整段没有推箱。见 `box-away.take.json`。
- 用工作台的 [缓存和标记](../../studio/bake.mjs) 逐帧验证两份重开工程。两版均读取到演员、布面、原地形三角面和水面。复核帧包括 `original-25.png`、`moved-112.png`。旧道路 `n_ymqnif` 缺少可画碰撞代理，工作台仍提示跳过该对象。

| 测量，单位毫米 | 原走位 | 换位 |
| --- | ---: | ---: |
| 平底动作对真实地形的最大支撑离地 | 138.53 | 48.57 |
| 只换动作、保留旧平底时脚跟代理最大追随误差 | 152.80 | 56.16 |
| 贴坡骨架支撑点对真实地形的最大垂直误差 | <0.001 | <0.001 |
| 支撑点球体对倾斜碰撞盒的有符号间隙 | −0.254 至 1.665 | −0.868 至 1.648 |
| 刚体求解后脚跟代理对倾斜盒最大穿入 | 0.020 | 0.110 |
| 支撑期刚体脚跟底部对真实地形的垂直间隙 | −0.003 至 0.582 | 0.005 至 0.724 |
| 支撑期脚跟代理最大追随误差 | 1.08 | 2.82 |
| 含摆腿的脚跟代理最大追随误差 | 7.04 | 25.18 |

两版各有 97 个支撑足帧，分别采样脚跟和脚尖共 194 点。支撑时段沿用平底原轨的已确认区间。脚跟、脚尖按 45 和 20 毫米半径估计。竖直间隙量球底到同一 XZ 的真实三角面，高于地面为正。碰撞盒间隙量球心到最近倾斜盒的有符号距离减半径。追随误差量刚体代理实际球心到动画目标的三维距离。地形竖直误差、球对盒穿入和追随误差分别记录。脚尖只有几何测量，没有独立刚体。未检验最终鞋底蒙皮或真实支撑力。

## 再次移动演员

从平底源工程调用 [reblock](../../placement/index.mjs)，再将新走位交给 [livePreview](./index.mjs)。它调用 [walkingPreview](../preview.mjs)，把贴坡关节复制回完整场景，保留原采样轨的扭转并随新骨向调整腿部世界旋转。该演员已完成脚部求解，所以关闭重复的水平地面修正，原支撑区间保留在 `metadata.grade.supports`。下游刚体、机械约束、布料与水面从头运行。预演和确认仍由宿主的 `createSession` 控制。

```js
import {reblock} from '../../placement/index.mjs'
import {createIndexedFloor} from '../cells.mjs'
import {livePreview} from './index.mjs'
const staged=reblock(flatSource,{id,offset:[0,0,.75]}).project
const {project}=livePreview(staged,id,{
  revision:map.revision,sample:createIndexedFloor(map),bedId,waterId
})
```

每次换位、转向、换动作、改切入帧或改地形后，都要重算整段支撑、关节与下游响应。工作台直接挪动已贴坡的轨道不会再次查询地形。此次试算区 X 从 0.10 至 6.010 米，Z 从 −48.57 至 −44.57 米。超出时要先扩展对应水域和地面。换位版实际脚迹 X 为 1.279 至 5.318 米，Z 为 −46.084 至 −45.762 米。当前入口只处理单人连续上缓坡、下缓坡及平地步行。遇到手部握持、独立避让、坐靠支撑、过陡或缺失地面时停止。

## 近似与复核

当前刚体接口不接受地形三角网格。按旧水平区域采样，取角点和中心高度，在每格拟合斜面。比较六种尺寸后选 23 × 16 格，共 368 个静态盒。实际间距约 0.257 × 0.250 米，厚 0.08 米。倾斜盒跨格处可能有微小台阶或重叠。工作台显示的 300 个三角面从原地形逐面提取，使用单独摘要并保留源几何和三角面编号，真实误差另查原地图。单一水面只能使用统一深度。原有 64.38 毫米会让贴坡后的脚从水底穿出，原走位漏掉 14 个触水帧。现在以最深采样点给出 322.01 毫米的统一水深，保持原传播速度。局部浸没、岸线裁切和逐点水深仍是近似，不能据此推断真实浮力。布带只受演员代理驱动。

在仓库根目录使用 SDK 已有依赖执行以下命令。仅向 C 盘运行目录写入新文件。

```powershell
$root="$HOME/Documents/ZaojingReview/CinePhysics-1213/core/grade/live"
New-Item -ItemType Directory -Force -Path $root | Out-Null
$env:TEMP=$env:TMP=$root
node --test --test-concurrency=1 MapStudio/physics/core/grade/live/live.test.mjs
node MapStudio/physics/core/grade/live/run.mjs
if ($LASTEXITCODE) { throw '联测失败' }
$out=(Get-ChildItem $root -Directory -Filter 'run-*' | Sort-Object CreationTime -Descending | Select-Object -First 1).FullName
node MapStudio/physics/core/grade/live/studio.mjs "$out"
node MapStudio/physics/core/grade/live/audit.mjs "$out"
```

默认读取 `core/ensemble02` 两个平底源镜头和 `core/grade/run-zmlK6i` 的独立步态对照。可依次传入两个目录。所有版本的重开求解都按第 24、47、48、0、123、60 帧回拖核对。撤销后全部帧摘要等于原版。检查 `report.json`、`studio.json`、`audit.json` 及 `*.trace.json`。带 `-source` 的版本保留平底原片，带 `-flat-collision` 的版本仅替换骨架并保留旧碰撞地面和水层，供复现误差。
