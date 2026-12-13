# 镜头演员换位

浏览器与 Node 均可直接导入 [index.mjs](./index.mjs)。仅依赖演员目录的 contacts.mjs 与 math.mjs。示例从 C 盘加载的镜头副本生成候选，原工程和道具不动。需要预览时用 SDK 的 `createTake(candidate.project)` 回放，确认后由宿主调用 `session.approve(candidate.id)`。

```js
import {reblock} from './index.mjs'
const {project,diagnostics}=reblock(session.project,{id:'lead',offset:[0,0,.75],yaw:0})
const candidate=session.propose(project)
```

位置为世界米数，右手系 Y 向上。先绕目标演员首次出现的骨盆旋转，再平移，角度为弧度。没有骨盆则取左右大腿中点，再尝试左掌、右掌和手部关节。整段共用首帧转心。关节、根姿态、手掌、腕、肘、掌垫、各指关节及世界旋转一起更新。真实演员编号和左右手意图保留。显式抓放仍须通过接触检测。已有演员系统时重算支撑和脚底区间。动态支撑、已横移的旧参考面和原走位专用的手部避让修正会跳过并报告，需按新场景再绑定。只换走位，原有坐下或伸手动作仍会播放，可能出现对空坐下等情况。

## 复测

在仓库根目录运行。需要已安装 SDK 依赖及原始 bench02、bind/run-NPx4Fh、director-clip 三组镜头。浏览器测试使用本机 Chrome 或 Edge，无需开服务。

```powershell
$root="$HOME/Documents/ZaojingReview/CinePhysics-1213/core/placement"
$env:TEMP=$env:TMP=$root
node --test --test-concurrency=1 MapStudio/physics/core/placement/placement.test.mjs
node MapStudio/physics/core/placement/run.mjs
$out=(Get-ChildItem $root -Directory -Filter 'run-*' | Sort-Object CreationTime -Descending | Select-Object -First 1).FullName
node MapStudio/physics/core/placement/browser.mjs "$out"
```

实测在 `C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/placement/run-f9wx11/`，含 report.json、browser.json、node-test.txt 和每版可编辑镜头。5 个独立测试通过，包含换名、双人四手、旋转往返、脚底重算及旧握持清理。Chrome 159 与 Node 逐字段对照，数值取十位小数。三组预览、确认、撤销、重开均通过，10 版各回拖三次。原版与撤销全部帧摘要相同。

- `bench-original.take.json` 为 524 帧坐凳镜头。演员沿 X 移动 1 米后，坐面接触从 240 次、手部从 27 次降为零。
- `handoff-original.take.json` 为 52 帧交接。接收者沿 X 移动 1 米再调转朝向至半圈，第 24 帧交接消失，第 33 帧抓空。此镜头只含手部跟踪点，没有全身最终蒙皮。
- `dock-original.take.json` 为 48 帧浅滩。沿 Z 加 0.75 米生成 `dock-target.take.json`，第 8 帧右小腿接触箱体，箱心最终沿 X 比原版多移 0.594 米。沿 Z 减 3 米生成 `dock-far.take.json`，演员离开水域计算区，仍记录箱体第 7 帧入水。此处所有浅滩镜头均已开启 `systems.environment.fields=true`。在每帧 `channels.environment.surfaces` 取 `kind==='water'` 的表面 s。68 × 68 节点坐标为 `[s.bounds[0]+i*s.dx,s.y+s.height[j*s.nx+i],s.bounds[1]+j*s.dz]`，未求解矩形外的水。
