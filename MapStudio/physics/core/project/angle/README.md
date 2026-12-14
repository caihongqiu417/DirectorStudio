# 在工作台换持物角度

本机审片入口为 `~/Documents/ZaojingReview/CinePhysics-1213/core/project/kit-MbULSk/review/index.html`。先看第 9 组的四手与道具，再看第 10、11 组的固定全身正反面。旁边的 `studio.html` 可以独立打开，所有轨道在本地读取。

1. 打开页尾“落地版”的罗盘或杯子。选择“换持物角度，让递出者少弯手腕”，点“计算预览”。左边是已确认的落地版。
2. 看第 24 帧的递出手、接收手和道具角度。反面复核第 28 帧接收腕弯与第 30 帧杯子位置。第 35 帧仍持有，第 36 帧开始自由运动。先整段原速看，再用手部近景定位。
3. 确认后另存导演作品。新文件只使用原生道具与姿势字段。撤销、重做、放弃均由独立试拍会话处理。重新打开文件会开启新编辑记录。
4. 要保留原道具构图并缓慢松指时，改从同一落地版选择“交接时稳住肘部，松手时放开手指”，另存[联动作品](../bundle/README.md)。两条路线不能混用实测记录。

## 实测取舍

| 可见变化 | 罗盘 | 杯子 |
| --- | --- | --- |
| 第 24 帧递出腕弯 | 111.15° → 75.20° | 90.28° → 63.69° |
| 第 28 帧接收腕弯 | 51.84° → 56.95° | 55.59° → 67.24° |
| 展示方向改变 | 21.05° | 20.00° |
| 道具中心偏移峰值 | 第 24 帧 21.01 毫米 | 第 30 帧 60.17 毫米 |

两份改编均按实际播放器正、倒序采样两人全骨架和四手。运动按作品 24 fps 量取，帧间为三角形线性扫掠，未检出手与手、手与道具相交。没查袖口、躯干、自碰或真实非整数帧。相同加载顺序下第 36 帧起原生实测姿态与几何摘要均相同，杯子独立冷启动时手面顶点最大偏差 0.000731 毫米。这里仍是普通版的松指速度，未合入外部的手指缓出轨道。[候选筛选和被否决的试验](../handle/README.md) · [双人全身采样](../anglecapture/README.md)

同一审片包第 12、13 组为[减少脚掌擦碰](../../grade/stepfit/README.md)。两种脚步方案都从“调整膝盖后”的同一输入开始。第 7、8 组优先降低穿入峰值，第 12、13 组也要求超过 1 毫米的作品帧数下降。不要忽略换位后第 26 帧的局部退步。

## 最小调用

```js
import {choose,choices} from '../model.mjs'
import {renderStage} from '../landing/runtime.mjs'
import {savePackage} from '../browser.mjs'

const control=choices(landed).find(c=>c.action==='angle')
if(control){
  const preview=choose(landed,control)
  const cache=await renderStage(preview,R)
  if(await confirmPreview(cache))await writeNewCopy(await savePackage(preview,cache))
}
```

由宿主提供确认和另存，R 是初始化完成的 Rapier。动作来源是原生播放器实测，工作台使用右手坐标、Y 向上、米和 xyzw 四元数。明示保存旧版自由运动时，`systems.rigid.referenceRelease` 是同一道具松手前的两帧原版位置与旋转，按 tick 递增。仅当最后持有的位置在 0.001 毫米、角度在 0.001° 内匹配时，使用该组质心和角速度重算落地。未设置时继续从当前动作推导。此分支用于导演保留落地关键帧的选择，改过持物速度后并未重新设计抛物。

已确认的实测目录由 `register.mjs` 从两次独立读回建立，未提供相符采样时不会显示新选项。只给出当前两份已审镜头的选项，输入其它角色和道具后需重新采样、筛选和复测。工作台保存前重新核对画面、关节、普通版与实测包摘要。改动前后导出的原生文件分别与各自实测包逐字节一致。试拍工具与采样器均未修改共享播放器或原作品。

## 复现

在 `MapStudio/physics` 运行，私有数据留在本机。工作台交互录屏来自 `project/angle/check-23`，与 `grade/stepfit/check-24` 共用的最终页面为 `studio/director24.html`。第二个目录含三路走位的确认、撤销、重开和换位记录。完整包仅在本地 `project/kit-MbULSk/review.zip`。

```powershell
$c="$HOME/Documents/ZaojingReview/CinePhysics-1213/core"
$p="$c/project"
node --test core/release.test.mjs core/project/handle/rotation.test.mjs core/grade/stepfit/stepfit.test.mjs
python -B core/project/anglecapture/verify.py "$p/anglecapture/run-mocat580"
node --single-threaded core/project/angle/register.mjs "$p/combined/library-nkN5eD" "$p/anglecapture/run-mocat580" "$p/handle" "$p/angle"
node core/studio/check-ensemble.mjs "$c/studio/director24.html" "$p/angle/library-20YLNg" "$p/angle/test-next" --angle --video
node --single-threaded core/project/angle/mismatch.mjs "$p/angle/library-20YLNg" "$p/angle/check-23" "$p/angle"
node core/studio/check-ensemble.mjs "$c/studio/director24.html" "$c/grade/stepfit/run-262vcr" "$c/grade/stepfit/test-next" --stepfit "--from=$c/grade/placement/check-18" --video
node core/project/kit/build.mjs "$c" --angles
node core/project/kit/check.mjs "$p/kit-MbULSk" --angles
```

## 回归记录

两件作品各做 11 次错配试验，包括跨作品加载、混用配套轨道、改两个松手参考帧、手动改演员或持物角度、改测量或扫掠记录。重新生成合法清单也要核对有效内容。每项均需拒绝错配，最后从未改的会话重新导出，要求文件摘要与改动前一致。初测见 `project/angle/negative-zxHsQn/checks.json`。

从 ZIP 解压后使用离线浏览器完整播放，见 `project/kit-MbULSk/test-1WcWCV/report.json`。32 组共 66 段，5,996 帧全部解码，原速播放未记录到掉帧，30 份作品或试拍记录都在工作台重新打开。这个数字表示已有影片的播放情况。骨骼采样、脚步求解和影片制作均需额外计算。
