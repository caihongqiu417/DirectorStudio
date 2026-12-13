# 把帧间检查带进试拍

工作台的“需复核”按作品整帧统计。“帧间手物”和“帧间双手”指从这一帧到下一帧之间，三角面按对应顶点沿直线移动时找到的相交。点击轨道名称，会停在区间的起点。多个相邻区间也可以逐个跳转。“帧间待查”表示计算有未决项。“帧间未检查”的镜头不能据整帧记录判断过渡是否安全。

## 最小接入

在可信的本机镜头库里，给每个**已采样**的试拍方案附上它自己的 `sweep` 记录。新增的避让方案包含独立重采的 `frames`、原有握持和收手修正，以及新增的 `crossing` 姿势键。记录与演员无关的假设、采样和文件对应见[帧间复核](sweep/README.md)。

```js
import {createTake,createSession} from '../../index.mjs'
import {choices,choose} from './model.mjs'
import {savePackage} from './browser.mjs'
import {bake} from '../studio/bake.mjs'
import {inspectIntervals} from './intervals.mjs'

const session=createSession(source)
const trial=session.propose(choose(source,choices(source)[selectedIndex]))
const cache=bake(createTake(trial.project),undefined,trial.project)
await inspectIntervals(trial.project,cache)
// 在此显示 cache.intervals 以及每帧的 flags 和 details。
// 仅在用户确认后执行，另存时保留原作品。
const confirmed=session.approve(trial.id)
const bytes=await savePackage(confirmed,cache)
```

加载和试拍时，工作台在内存里重建拟另存的包，比对整个包的 SHA-256、帧率、帧数和逐段事件。版本不符则取消此次计算，保留当前镜头。试拍时不改写文件。撤销使用 `session.undo()` 生成新预览，确认撤销后可导出与原版逐字节相同的副本。外部改过动画的作品要重新取样。

## 两次接戏与回归

以下路径相对本机 `~/Documents/ZaojingReview/CinePhysics-1213/core/`。作品、模型、采样和录屏留在本机。

- 用 `studio/director09.html` 打开第 2 个镜头，试“双手避让”。整帧无相交提示。第 19→20 帧是接收手与杯身，第 28→29 帧是两只手。工作台照片在 `project/review09/1-interval-19.png` 和 `1-interval-28.png`。放弃后改试“帧间避让”。
- 修正只影响接收手所在手臂的第 15 至 23、26 至 33 帧。接触提示帧 24、松手和道具轨迹不变。整帧 52 个，线性检查 51 段，手物和两手均无相交或未决。另一个道具和角色组合也通过 52 帧和 51 段检查。
- 接收手腕相对前臂的相邻帧转角峰值从 28.09° 到 28.78°，腕弯峰值从 54.95° 到 55.59°。两键可独立修改。仍需导演按表演取舍。没有把直线插值当作播放器真实小数帧，也未检查袖口和全身。
- 浏览器确认、另存、重开和撤销见 `project/review09/result.json`。两份另存作品的 SHA-256 与各自复核的 Player 输入相同。两机位 4 段原速对照在同目录，24 fps 共 208 帧，离线浏览器回放见 `project/play09/report.json`。早期版本、单人松手和推箱回归在 `project/native09` 和 `project/contact/review09`。

## 复现

先按[上一版试拍](DELIVERY.md)和[帧间复核](sweep/README.md)取样。在 `MapStudio/physics` 执行下列步骤。目录名换成本次命令输出的新目录。

```powershell
$p = Join-Path $HOME 'Documents/ZaojingReview/CinePhysics-1213/core/project'
$s = Join-Path $p 'sweep'
python -B core/project/contact/sample.py "$s/candidate-F02MAH/1.directorpack"
node core/project/review-intervals.mjs "$p/recovery-rQKbrz" "$s/check-pcpicJ" "$s/candidate-F02MAH" "$p/contact/sample-v1rdkcaa" "$s/reopen-j6kaxb7b" "$s/pass-NYlgwC"
node --test core/project/intervals.test.mjs
```

用新生成的 `project/intervals-DWUOFM` 替换上一版试拍中的 `project/recovery-rQKbrz`，构建七镜头页面。对新目录运行 `node core/studio/check-ensemble.mjs 页面.html 新镜头目录 新证据目录 --rehearse --video`，再运行 `node core/project/desk/play.mjs 新证据目录 新回放目录`。
