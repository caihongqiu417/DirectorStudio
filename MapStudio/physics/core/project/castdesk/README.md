# 本地交接审片与另存

打开私有项目目录下的 castdesk/editor-cWjw5k/index.html。页面包含三件经 [播放器实排](../casttrial/README.md) 的作品、原速影片、测量和经过校验的工程副本。生成物含私有素材，只留在本机。无需启动服务。数据摘要从独立的原件、试排和影片凭据复算。仅用于本轮三次试排，接入新作品时需要重新取样和构建。

1. 选择作品，看左侧原作和右侧试排。切换正反面时保留所在帧。可以原速、半速、循环或逐帧看。点“看交接”跳到转手帧，点“看腕部突变”定位试排里相对前臂转角最大的那一帧。
2. 查看掌垫、手面间距、夹角和整段的最大腕点步长。腕角为肘腕方向和腕到中指根方向之间的夹角。单帧位移按作品帧间隔统计。两件补握面方向的版本有明显跳动，暂只供排查。第一件仍有折腕。
3. 点“选择这次试排”可取消。点“确认并另存试排”才发起单独下载。撤销、重做均只作用于本页当前作品。撤销后可另存原作。切换作品会取消未确认的试排。关闭页面不会移除已经下载的文件。第一件的 EX1 轨需配套读取器。

```js
import {review} from './session.mjs'
const session = await review({original,candidate,seal})
const selection = session.preview()
if (confirmedByDirector) {
  await session.confirm({confirm:true,revision:selection.revision,candidate:seal.candidate}, await rereadOriginal())
  await saveAsNew(session.exportCopy())
} else session.cancel()
```

original 和 candidate 为播放器重存的原作包、试排包字节，seal 中同名字段为各自的 SHA-256。这里原作指已采样的导演包，最初导入的 .director 原始 JSON 仍在 [导入记录](../castinput/)。页面使用嵌入的待审包，不能监听外部工作区变化。宿主编辑器接入时需在确认时重新取当前字节。接口可拒绝过期确认和确认过程中发生的取消。

在 MapStudio/physics 下，$p 指向私有 CinePhysics-1213/core/project。构建与浏览器实测需要现有的 esbuild、playwright-core 和本地 Chromium。原速在离线软件浏览器中播放。以下命令核实已存记录，重跑构建与播放需替换目录编号及两个输出摘要。

```powershell
$s='core/project/castdesk'
node --test "$s/session.test.mjs"
node "$s/verify.mjs" $p
node "$s/build.mjs" $p
node "$s/play.mjs" $p editor-cWjw5k
```

实测目录 editor-cWjw5k/check-WNTcjt。页面三件作品的六段正反影片均按原速播放到片尾。切换机位、逐帧、半速、循环、取消、确认、撤销、重做和九份下载均复验通过。原件、试排和重做下载逐字节匹配，网络请求为零。页内跳到首帧后开始计回调，其中两片少收到一次回调，故逐帧完整性另用 [从头播放的独立检查](../casttrial/README.md) 核实。
