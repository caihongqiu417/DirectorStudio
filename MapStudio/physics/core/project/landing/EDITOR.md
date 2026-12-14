# 在工作台按外形重算落地

本机输出根为 `~/Documents/ZaojingReview/CinePhysics-1213/core`。打开 `studio/director14.html`。前两个镜头先选择持物避让或帧间避让，第三个镜头可设为第 15 帧松手。预览并确认一次，再试“松手后按外形落地”。左侧保留上次确认的盒形版本。点“撞地冲量”，可看到求解步末的高度和作品帧末的高度。确认后回到与原版对照，另存导演作品或试拍记录。重新打开会开始新的撤销记录。

## SDK 接入

```js
import R from '@dimforge/rapier3d-compat'
import {createSession} from '../../../index.mjs'
import {choose} from '../model.mjs'
import {savePackage,fromPackage} from '../browser.mjs'
import {renderStage} from './runtime.mjs'

await R.init()
const session = createSession(approvedRelease)
const candidate = choose(session.project, {action:'landing',id:session.project.native.id})
const change = session.propose(candidate)
const cache = await renderStage(change.project,R)
if (await confirmPreview(cache)) {
  const copy = await savePackage(session.approve(change.id),cache)
  const opened = await fromPackage(copy,'copy.directorpack',library,{landing:true})
  opened.validate(await renderStage(opened.source,R))
} else session.discard(change.id)
```

每次从可序列化的试拍参数重建当前模型凸包和惯量。导出必须用同一作品、同一调整和同一自由运动轨迹计算的缓存。单独用普通时间轴计算会缺少外形后端和轨迹核对，导出时会被拒绝。撤销、重做使用 `session.undo()`、`session.redo()` 重新提案，确认或放弃的步骤相同。

加载已知副本时，先匹配所有附件、作品字段和重算后的完整道具轨道。未登记的外形副本先试盒形版本，若核对失败且有 `opened.alternate`，再调用一次 `opened.alternate()` 获取外形方案。两者均需 `validate` 通过才可替换原镜头。独立模型若脱离镜头库，已有轨迹按作者关键帧只读回放。其他演员和布景仍需要对应采样。

## 可复查的证据

- `project/landing/check-13` 记录两件交接作品在工作台调整、放弃、重新确认、导出、撤销、重做、重开及篡改一处自由运动键的结果。正反面 4 段共 208 帧，`play-13/report.json` 全部观测。加入缓存核验后的 `check-14` 重新导出相同的三件外形作品。
- `project/contact/sample-y1sqp5qg` 用隔离的无图形播放器重新读取单人放杯的盒形和外形副本，以及两份交接外形副本。共 200 帧、15,192 个关节位置，全部与工作台一致。自由运动位置最大误差 0 毫米，最大转角误差小于 0.000025 度。记录在 `project/landing/readcheck-nly9pE/report.json`。
- 单人放杯的首次正冲量在 F25。该步末模型最低点离地 0.406 毫米，F43 最深下穿 0.313 毫米。两人交接的数值见[外形实验](README.md)。单人作品没有补做双人手部扫掠。两份交接的 51 段检查用各自新轨道的实际蒙皮重算，未登记的方案显示“帧间未检查”。
- [工作台测试](check.mjs) 用原作者帧率复拍。重放速度不代表逐帧实时重新计算的速度。已有轨道较多、非平面地形、凹槽支撑和可变缩放均需另行处理。

在 `MapStudio/physics` 执行。将输出放在本机独立目录，测试夹具只保留在已授权设备。注册脚本只接收已实测整段无异常的对应包。发现相交或证据不一致时停止，保留原版。

```powershell
$root=Join-Path $HOME 'Documents/ZaojingReview/CinePhysics-1213/core'
$p="$root/project"
$env:TMP=$env:TEMP="$root/tmp"
$env:MAP_DIST="$root/dist"
node --test core/project/project.test.mjs core/project/landing.test.mjs
node core/project/landing/register.mjs "$p/intervals-DWUOFM" "$p/landing/player-IRtCEI" "$p/gripcheck/read-aieedetd" "$p/gripcheck/surface-gocmwvpa"
$lib="$p/landing/library-J2UBns"
$run="$p/landing/recheck-"+[guid]::NewGuid().ToString('N')
node core/studio/check-ensemble.mjs "$root/studio/director14.html" $lib $run --landing --video
node core/project/landing/player-check.mjs $lib $run "$p/contact/sample-y1sqp5qg" "$p/studio-s0jyf9/2.original.take.json"
```
