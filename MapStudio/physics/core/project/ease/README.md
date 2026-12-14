# 换持物角度后再单独松指

先在工作台确认退手和外形落地，试拍“换持物角度”，看过接收者手腕和构图再确认。此时可选“保持角度，松手时缓缓放开手指”。左侧是已确认的持物角度，右侧只改手指。确认后用“另存联动作品”，或保存试拍记录继续编辑。普通导演作品保留新角度和原生道具运动，普通播放器忽略松指扩展，原版保存可能丢失扩展。

## 接入与边界

```js
import {compileRelease} from './clip.mjs'
const track = compileRelease({
  copy, actor, side, cueId, exchange, lastHeld, fps, seconds: 0.25
}, samples)
```

`copy` 是未经扩展的导演包 SHA-256。帧从零开始，`exchange` 是交接帧，`lastHeld` 是最后持有帧。每项采样含 `tick, occupied, joints`。每个指骨提供唯一的 `id`、原动捕局部旋转 `raw`、实际局部旋转 `rotation`，采用同一骨轴的单位四元数，顺序为 x y z w。再次占用后终止缓出。算法不依赖引擎，允许左右手、不同指骨数和帧率。当前工作台的实采回放适配器需要递出手五指各三节，针对明确落空的交接，由已测副本的摘要选用对应轨道。不会自动把未测作品判为合格。

根据最后持有帧相对当帧原动捕的偏转，在后续各帧原动捕上逐渐消除偏转，沿用 [gripcheck](../gripcheck/release.mjs) 的局部四元数计算。只在手腕求解后、蒙皮前应用指骨。旧版稳肘轨道不参与。普通包、轨道、测量行和预览都要匹配，否则保留当前镜头。轨道包含摘要，接入方仍需用可信的本地实测清单授权。接线见 [联动作品](../bundle/README.md)。

## 本机验证

本地证据根目录为用户文档下的 `ZaojingReview/CinePhysics-1213/core`。私有作品、模型和播放器不随源码分发。复核脚本要求有本地前置实测资料、Python 3.14、NumPy、Pillow、.NET 与 FFmpeg。以下命令从 `MapStudio/physics` 执行，后续步骤使用各自新生成的目录名。原生验证在隔离的 Unity Player 中以 CPU 求值和 BakeMesh 进行，未改安装版，未做 GPU 画面测量。

```powershell
$p = "$HOME/Documents/ZaojingReview/CinePhysics-1213/core/project"
$env:TEMP = $env:TMP = $env:MAP_DIST = "$p/ease"
node --test core/project/ease/clip.test.mjs
node core/project/ease/prepare.mjs "$p/anglecapture/run-mocat580" "$p/ease"
python -B core/project/ease/play.py prepare-uysVqV run-mocat580
python -B core/project/ease/audit.py run-pgi4dkfi run-mocat580
python -B core/project/ease/film.py audit-tyithp7s
node core/project/ease/register.mjs "$p/angle/library-20YLNg" "$p/ease/audit-tyithp7s"
node core/studio/check-ensemble.mjs "$p/../studio/director25.html" "$p/ease/library-M6WobE" "$p/ease/check-new" --ease --video
node core/project/kit/build.mjs "$p/.." --ease
```

- `project/ease/run-pgi4dkfi` 两份启用联动的单文件作品，无旁挂轨道。每份 52 帧，24 fps，正倒序一致。每份另查 80 次历史采样，涉及改名、撤销、重做及另存重开。六份改过标题、手别或指骨的包被拒绝。
- `project/ease/audit-tyithp7s` 保留逐帧数据。每份 51 段，四手之间及四手与道具之间的对应顶点直线扫掠未见相交。未覆盖任意曲线插值和衣袖。只改第 36 至 40 帧递出方指骨，肘腕位姿、另外三只手及道具网格与换角度原生版一致。
- 第 36 帧两件道具的指面单帧最大位移均从 77.08 降至 5.88 毫米。第 38 帧从 10.20 上升到约 17.28 毫米。计入第 41 帧接回原表演，窗口峰值从 77.08 降至约 17.28 毫米。第 36 帧罗盘与杯子的掌垫距离分别为 6.23、8.75 毫米，最小手物表面间隙为 5.79、5.49 毫米。原生角度版的接收腕弯及道具偏移依旧存在。
- `project/ease/film-zfix77u7` 的 front 和 reverse 各 104 帧。第一段罗盘，第二段杯子。每段上排保留原手势，下排启用缓出，采用真实蒙皮几何重绘。`project/ease/check-25` 的四段正反工作台原速回放可对照全身骨架，逐帧倒查仅五帧不同。取消、确认、撤销、重做、普通包和联动包导出、两种重开、错误轨道保留原镜头均有记录。
- `project/kit-Hv6Urx/review/index.html` 提供本地审片，`studio.html` 可继续编辑，`ease` 存放两个联动包。源码不含本机作品。

## 接收者退手和递出者松指一起保留

从换持物角度的作品选择“收回接收者的手，减小腕弯”，先对照两人全身，确认后再试“保持退手，松手时缓缓放开手指”。可分两步取消和撤销。退手使用接收者原生的三条姿势键，落空前第 0 至 24 帧和第 35 帧起均保持原样。演员和动作未换，导出包已经变化，所以对新的退手包重采全身和手指，重新绑定独立轨道。

- [退手实测](../retreat/README.md)记录了放弃的候选。两件作品的退手会带动接收方另一只手腕最多 10.09 和 15.00 毫米，脚最多 8.92 和 13.55 毫米，骨盆最多 11.33 和 16.77 毫米。空着的手若还扶着别的物体，请另查接触。
- `project/ease/run-8t2vrnvw` 启用了[保存保护](../resave/README.md)与 [联动接入](../bundle/README.md)，实测独立播放器。两件退手并松指的联动包均通过改名、撤销、重做、另存、重开和倒序采样，六份错配包均拒绝。`audit-jgsyrg50` 分别核对退手包与追加松指版的 52 帧、51 段四手与道具扫掠和实际指骨，第 36 至 40 帧只改递出者手指。
- `project/ease/check-26` 记录工作台两阶段确认、放弃、撤销、重做、保存、重开和错配拒绝。导出的原生退手包与联动包分别逐字节匹配播放器实测版本。退手前后的同机位实采看 `project/retreat/film-irzyngzg`。保持退手只改松指看 `project/ease/film-ed178avp`。
- `project/kit-RK27Lv/review` 的 `retreat` 为可用原生播放器打开的退手包，`release` 为退手加松指的联动包。`road` 是[山道试拍](../../grade/port/README.md)和初稿。工作台打开导出记录时，路线名沿用源镜头，当前动作和物件位置以作品帧和实际场景为准。

```powershell
node core/project/ease/prepare.mjs "$p/retreat/world-1opy8km6" "$p/ease"
python -B core/project/ease/play.py prepare-cRu2je world-1opy8km6
python -B core/project/ease/audit.py run-8t2vrnvw world-1opy8km6
python -B core/project/ease/film.py audit-jgsyrg50
node core/project/ease/register.mjs "$p/ease/library-M6WobE" "$p/ease/audit-jgsyrg50"
$lib = "$p/ease/library-jtSi5M"
$body = "$p/motionfit/review-QkodDX"
node core/studio/build.mjs "$lib/0.original.take.json" "$p/../studio/director26.html" "$lib/1.original.take.json" "$p/studio-s0jyf9/2.original.take.json" "$p/intervals-DWUOFM/dock.original.take.json" "$p/../ensemble02/bench.original.take.json" "$body/0.original.take.json" "$body/1.original.take.json"
node core/studio/check-ensemble.mjs "$p/../studio/director26.html" "$lib" "$p/ease/check-new26" --ease --video
node core/project/kit/build.mjs "$p/.." --scene
node core/project/kit/check.mjs "$p/kit-RK27Lv" --scene
```

本机复跑请选择新的输出目录或文件名。审片包汇总的是上述固定批次，重新拍摄后需在 [scene.mjs](../kit/scene.mjs) 指定对应的实测目录并再过校验。
