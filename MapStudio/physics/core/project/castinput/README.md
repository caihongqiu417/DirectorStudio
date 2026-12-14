# 从导演作品取样交接动作

双人、单次成功交接的 .director 可以独立打开。一次导入在内存里保留原始 JSON 和已核实的附件。应用只接收一份新包，调用方选择另存位置。原作包含的其他字段不参与重写。手动取消、原作变化、重复点击或附件摘要错误都会停止。

```js
import {prepare} from './index.mjs'
const view = await prepare(originalBytes, readLocalAsset)
// 展示 view.info 中的帧段、原件摘要和依赖，取消时调用 view.cancel()
if (confirmedByDirector) {
  const copy = await view.commit(await rereadSource(), {confirm:true, token:view.token})
  await saveAsNew(copy)
}
```

回调只接收内容摘要组成的相对资源路径，返回 Uint8Array。适用于已授权的本地作品。资源目录只读，命令行验证器拒绝指向别处的路径。仅接受现有包格式支持的附件。未识别的扩展字段按原字节保留，不保证第三方引用可解析。占用上限按解包前原件 32 MiB、单个附件 128 MiB 和未压缩合计 250 MiB 检查。交接持有时段为左闭右开，结束帧 −1 表示持续到片尾。未进入交接时段时空持有人合法，后续穿戴另查。已有修正轨、故意落空、多次交接和共享握持未覆盖。

## 复核过的作品

本机 CPU 播放器副本使用无图形模式，实际调用编辑、撤销、重做、再次撤销、另存、重开，逐帧取出最终蒙皮、掌垫、姿态与道具，再反向回拖全段。原始 .director 和播放器重存版分别记录摘要。参考 [Maya 原速预览](https://help.autodesk.com/cloudhelp/2024/ENU/Maya-Animation/files/GUID-1C6EDC8D-DA67-490E-81F1-1205336DEBD9.htm) 和 [Epic 回放调试](https://dev.epicgames.com/documentation/en-us/unreal-engine/animation-rewind-debugger-in-unreal-engine) 分开保留完整动作与帧级数据。这里先量基线，修改后同机位影片由后续排练生成。

|作品|长度，24 帧每秒|交接帧|整帧相交数|相交区间数|帧间未决面片对|
|---|---:|---:|---:|---:|---:|
|渡口的罗盘 · 给演员换动作|87|63|0|3|0|
|伸手与交接|64|27|34|35|0|
|领航罗盘 · 穿戴与递交|89|27|56|57|47|

两组演员共 240 帧。第一个作品在 56→57、59→60 和 67→68 帧手穿过道具。交接帧给方、接方的最终手面距物 0.47、0.50 毫米，掌垫却距物 23.66、28.74 毫米，肘腕和腕到中指根的方向夹角达 102.76°、166.05°。需另查折腕。后两件的持有区间均为第 15 到第 48 帧，49 帧起交接持有人已空。第二件最后一段切入在 48→49 帧，第三件在第 70 帧仍有相交。此处按四只手与道具共十组面片检查，区间为相邻两帧顶点直线插值。相交对数无法表示深度。旧报告中假定持有到末尾的 receiverPost 与锁定误差不适用于提前放手作品，load.mjs 使用实际起止帧重新核对。

## 复现

在 MapStudio/physics 运行。$p 指向私有证据根目录 CinePhysics-1213/core/project，$ex 指向测试副本的 StreamingAssets/Examples。仅在配置好的独占离线副本运行播放器，依赖和保护见 [播放器](../holdtrack/) 和 [网格审核](../exchangecheck/)。脚本中的确认仅用于建立私有测试副本。

```powershell
$env:SWIVEL_HOME=$p
node --test core/project/castinput/import.test.mjs
node core/project/castinput/build.mjs $p "$ex/BvhExchange.director" "$ex/TwoHands.director" "$ex/WearStudy.director"
python -B core/project/castinput/player.py build-veLgWl play-2552dxtt
python -B core/project/castinput/player.py verify host-vmi2oavz
python -B core/project/exchangecheck/run.py "$p/castinput/host-vmi2oavz" "$p/castinput" --keys 0 1 2
```

目录编号替换为本轮输出。现有凭据在 castinput/build-veLgWl/selection.json、host-vmi2oavz/receipt.json、series-b8n580o5/series.json 和其下 report-9_tjucfo。load.mjs 用独立保存的三份摘要逐次检查。更新凭据须独立核对后由调用方传入。私有作品、播放器和录制物均不进仓库。
