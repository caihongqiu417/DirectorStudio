# 双人交接复测

可选的[道具表面避让实验](CONTACT.md)在刚体轨道上单独求解。两毫米候选已消除刚体接管后新增的全部九个相交帧，仍有四帧接收者的手套穿入道具。

**原片按作者轨道播放。刚体接管可预演，暂时别直接覆写镜头。** 递出者与接收者在第 24 帧完成归属切换，两条动态轨道也都产生了新的手与道具相交。判断交接时刻与判断皮肤是否穿入要分开。

## 从仓库根目录执行

已用 Node 24.13.0、SDK 锁定的 three 与 Rapier 0.21.0 在 CPU 上复测。使用已有手部缓存时运行 Node 即可。每次在独立的 `run-*` 目录保存实验，打印结果目录。命令只读原始工程和输入文件。

```powershell
$base = "$HOME/Documents/ZaojingReview/CinePhysics-1213/core/handoff"
$env:TEMP = $env:TMP = "$base/tmp"
New-Item -ItemType Directory -Force -Path $env:TEMP | Out-Null
$env:MAP_DIST = $base
$env:PYTHONDONTWRITEBYTECODE = "1"
$env:CUDA_VISIBLE_DEVICES = "-1"
node MapStudio/physics/core/handoff/run.mjs
```

手部读数来自上级证据目录中的 `grasp/baseline.json`。没有缓存时自动调用相邻的 [readback.py](../../grasp/readback.py) 从 `Evidence/PropRecastVerified` 重建到本轮输出目录，需 Python、NumPy 与 SciPy。预览允许修改独立的 `*.project.json` 副本中的世界偏移 `offsetMetres`、质量 `massKg`、意图 `intent`、刚体开关 `dynamics` 与每帧步数 `substeps`。源工程与手部采样的 SHA-256 必须一致。

```powershell
$run = "run-4rCokN" # 也可换成上一步打印的目录名
node MapStudio/physics/core/handoff/run.mjs "$base/$run/1-moved.project.json"
python -B MapStudio/physics/core/handoff/inspect_skin.py $run
python -B MapStudio/physics/core/handoff/review.py $run
```

后两步分别重算表面与制作对照片。画面用 Pillow、微软雅黑和 FFmpeg。审片脚本需完整测试输出，单独预览可传新目录给表面复测。重复审片会更新所选运行目录内的审片文件。编号 0、1 按输入顺序分别为罗盘和青釉杯。

## 最小接线

从 `case.mjs` 获取作品帧，按现有 SDK 使用右手系、Y 向上、米和 xyzw 世界四元数。示例假设当前模块与本目录同级，`scene` 是 [loadScene](../../scene/index.mjs) 读取的工程，`take` 是基线数组中的对应项。场景提供握点、实体与意图时间窗，手部和道具原始世界姿态来自同一版播放器实采，工程包自身不含逐帧蒙皮。

```js
import {makeTimeline} from './case.mjs'
const shot = makeTimeline(scene, take, {
  intent: true, dynamics: true, massKg: 0.3,
  offsetMetres: [0,0,0], substeps: 6
})
try {
  const cue = scene.interactions.find(e => e.kind === 'handoff')
  const frame = shot.at(cue.tick)
  console.log(frame.channels.grasp.owners, frame.events)
} finally {
  shot.dispose()
}
```

`makeTimeline` 依次调用场景、握持、刚体。先按作者动作采样，识别到 `grasp.acquire` 后才启动独立刚体。通过 `dynamicIds` 在下一求解步回填位姿，同时检查握点世界坐标。仅递出者提供递出意图，未把存档中的持有者、是否碰到、换手帧等标签写给接触判断。基线的掌垫取自原道具握点附近，存在原位置先验。

单步在作品第 12 帧因手部运动与上一帧刚体相差过大而提前释放。六步按 144 Hz 同步插值手指、掌垫、手掌与道具，旋转用球面插值，捕获与脱离距离仍是 12 和 45 毫米。播放仍为每秒 24 帧。事件的 `step` 记录原始求解步，`tick` 表示最早可见的作品帧。六步的换手发生在第 139 步，首次可见于第 24 帧。0.3 千克为实验假设。场景只建交接道具，无地面。移位未抓住时持续播放平移后的作者轨道，没有模拟自由落体。

## 实测与回看

证据在 [run-4rCokN](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/handoff/run-4rCokN/)。[原速三列对照](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/handoff/run-4rCokN/contact-24fps.mp4) 共 104 帧，1280×720、24 fps、4.333 秒。上排正面，下排反打，跟随同一原道具。近景用两只表演手的实采蒙皮和工程道具表面点重投影。[全身及反打存档](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/grasp/review-24fps.mp4) 可供核对原动作。

| 版本 | 罗盘 | 青釉杯 |
|---|---|---|
| 保留作者轨道、无递出意图 inferred | F3 持有、F24 共持、F26 换手 | F3 持有、F24 共持、F27 换手 |
| 保留作者轨道、给递出意图 reference | F24 换手 | F24 换手 |
| 刚体每帧一步 coarse | F12 误松手 | F12 误松手 |
| 刚体每帧六步 original | F24 换手，位置峰值偏差 4.033 毫米 | F24 换手，位置峰值偏差 4.819 毫米 |
| 道具全轨沿世界 Z 平移 20 厘米 moved | 全程未持有 | 全程未持有 |
| 撤销移位 undo | 与 original 逐帧一致 | 与 original 逐帧一致 |

[report.json](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/handoff/run-4rCokN/report.json) 保存 SHA-256、事件、峰值和跳帧检查。每个版本先连续播放，再从末帧回到 F24、F0、F25、F51 比较读数。会话验证取消、过期预览拒绝、确认与撤销确认，仅在内存演练。每次重算都验证工程包与手部输入未变。重新读取缓存和从空缓存重建两种路径的报告逐字节一致。

[罗盘表面](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/handoff/run-4rCokN/0-skin.json) 与 [青釉杯表面](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/handoff/run-4rCokN/1-skin.json) 对每帧四只手重新计算手与道具相交对数，原轨逐帧与存档一致。下表为 F24，距离单位毫米，每格按递出者、接收者顺序。掌垫重新在掌部三角面上找最近点，有别于求解输入中预选的固定采样点。

| 版本 | 掌垫至握点 | 手部表面至道具 | 两手最小间隙 | 手与道具相交 |
|---|---|---|---|---|
| 罗盘原轨 | 1.54 / 3.71 | 0.50 / 0.12 | 13.21 | 0 对 |
| 罗盘动态 | 0.84 / 3.89 | 0 / 0.60 | 13.21 | 递出者手套 9 对 |
| 罗盘移位 | 163.35 / 162.61 | 148.12 / 130.80 | 13.21 | 0 对 |
| 杯原轨 | 1.36 / 5.97 | 0.49 / 1.01 | 1.82 | 0 对 |
| 杯动态 | 0.99 / 5.62 | 0.50 / 1.54 | 1.82 | 0 对 |
| 杯移位 | 168.00 / 161.58 | 141.06 / 103.80 | 1.82 | 0 对 |

[全段新增相交帧](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/handoff/run-4rCokN/crossings.json) 包括罗盘 F17、21、23–27、29，杯 F19 的接收者皮肤与杯相交 22 对。杯在 F23 还保留原双手皮肤相交 59 对。到 F51，动态方案递出者掌垫已退出 695 / 684 毫米，接收者仍握持。相交对数不代表穿透深度。最小间隙仅在 F24 对四手与道具计算，双手间隙在 F23–25 复算。共面退化和帧间瞬时接触仍有漏检风险。未重算演员全身 IK、手指贴合、腕部与最终蒙皮，也未测在线引擎性能。

方法参照 [HandoverSim 论文](https://arxiv.org/abs/2205.09747) 和 [公开代码](https://github.com/NVlabs/handover-sim) 中实采动作与模拟交接的分工，回看流程参考 [Maya Playblast](https://help.autodesk.com/cloudhelp/2024/ENU/Maya-Animation/files/GUID-1C6EDC8D-DA67-490E-81F1-1205336DEBD9.htm) 与 [Epic 动画回放调试](https://dev.epicgames.com/documentation/en-us/unreal-engine/animation-rewind-debugger-in-unreal-engine)。
