# 正常交接可撤销的双臂修正

在原有剧情上做局部避让。保留交接帧、归属、两人走位、手腕的世界朝向、道具与摄影机。骨架输入、两骨求解、作品预览和签收都可独立运行。只有读取播放器最终蒙皮和写回姿态需要宿主适配。当前只接通隔离的导演片场播放器副本，共用播放器未安装 EX1 轨，直接在原版打开或重存可能忽略或丢失修正。

## 最小接法

```js
import {steer} from './solver.mjs'
import {rehearse} from './index.mjs'
import {prepareReview} from './review.mjs'

// upper、lower、hand 各含世界坐标 p 和世界四元数 q。delta 是腕的世界位移。
const pose = steer(arm, delta).pose
const trial = await rehearse(original, receipt, {world, states, target})
// 临时副本 trial.bytes 由隔离宿主重播并取样，独立复核后将结果与可信摘要交给界面。
const state = await prepareReview({original, candidate:trial.bytes, evidence}, seal)
const request = state.preview()
// 用户可取消 state.cancel(request.token)。确认时重新取得当前工程字节。
const next = state.commit(currentBytes, {...request, confirm:true})
// 单独保存 next，保留原文件。再次 preview 进入撤销，再次确认还原原文件字节。
```

求解器采用右手坐标、米、四元数 XYZW。臂长保持原值，沿肩腕方向最短转动输送原肘弯平面。拒绝直臂、反向共线和不可达增量。armSample 和 target 从采集器左手世界坐标翻转 X，在宿主按相反约定转换回来。接收动作只改参与的手臂。原角色的相对腕角仍会受前臂影响。

original 是原始 directorpack 字节，另外三个字节数组是同一次采样的世界关节、归属、逐帧左右腕位移方案。只接受一个正常交接。轨道绑定动作、原采样、演员、时间、走位、道具、每帧原始肩肘腕和物件实际变换。重播先算原接触再应用肩肘旋转，保持腕部世界朝向。任一手未到位，两手均回退。HistoryProbe 在实际 App 内执行移除、撤销、重做、改时刻、改走位、破坏轨道、恢复、另存、重开和正倒序回读。playback.py 只在独占测试克隆临时挂载适配器，由原有运行器保护并还原程序集。

[load.mjs](load.mjs) 展示如何重建临时作品，并把复核、逐帧几何漂移、历史记录和镜头绑定到独立受信摘要。哈希用于防混用或意外修改，不能鉴别发布者身份。不能让待审作品自己提供受信记录。重开仅接受同一对文件。用户改动工程后须重新实采，不能沿用旧预览。

## 已实测

本机资料在 ZaojingReview/CinePhysics-1213/core/project。两件正常版取自 git07，分别为罗盘和青釉杯。每件 24 帧每秒，F0 至 F51。见 [原版](../exchangehost/README.md)、[候选生成与镜像](../exchangefit/README.md)、[四手复核与原速片](../exchangecheck/README.md)。

|阶段|输入与实采|重点结果|
|---|---|---|
|原版|exchangehost/host-i402lsz1|F24 交接。罗盘 12 帧、杯 7 帧检出相交|
|首版|exchange/build-WlL0Hq、host-f0xlalo6|未见相交。罗盘递方 F30 腕相对前臂单步转角从 42.06° 增至 53.39°|
|第二版|exchange/build-q0GtyS、host-ul1osfbh|罗盘降到 44.01°，杯从首版的 40.78° 降到 34.66°，均略高于原动作|

第二版两件共 104 整帧和 102 个相邻帧区间，每处查四手和实物的十组配对，未检出交叉或未决。F24 接手表面间隙 0.444、0.480 毫米，掌垫间隙 4.326、6.850 毫米。换手后道具移动 618、540 毫米，持握相对位置最大漂移 0.225、0.913 毫米。递手 F25 已退离 1.5 毫米，但罗盘 F28、杯 F29 至 F30 再次靠近。递手原有 F24 折腕约 97.7°、79.1° 仍在。两件共用演员。测量覆盖手部最终蒙皮，未覆盖全部袖口或身体。帧间使用顶点线性插值，不能推断引擎小数帧的任意轨迹、真实夹紧、摩擦或负重。

## 复核与重跑

从 MapStudio/physics 执行。$root 为本机证据 core 目录。验证已有输出不启动播放器。项目样本和前置依赖见上方三个目录，公共仓库只含代码与说明。

```powershell
$p = "$root/project"
$env:EXCHANGE_HOME = $p
node --test core/project/exchange/exchange.test.mjs
python -B core/project/exchange/playback.py verify host-f0xlalo6
python -B core/project/exchange/playback.py verify host-ul1osfbh
node core/project/exchange/build.mjs $p host-i402lsz1 refine-ro7nft3c
```

重新实采需独占经验证的私有 CPU 测试克隆并预留空间。用上一步返回的新目录名运行下行，再按 exchangecheck 的 --before 和 --film 命令重算，并换用实际生成的目录和摘要。测试使用的私有克隆为 play-2552dxtt。

```powershell
python -B core/project/exchange/playback.py $newBuildName play-2552dxtt
```
