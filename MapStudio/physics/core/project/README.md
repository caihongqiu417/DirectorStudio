# 剧情物理试拍与导演作品往返

从[工作台膝盖试拍](../grade/knee/README.md)打开当前工作台和原速审片包，内含[手臂、松指和落地联动](PERFORMANCE.md)。早期记录见[落地、交接和贴坡试拍](RETURNS.md)及[双手避让与审片包](DELIVERY.md)。

[七镜头版](REHEARSE.md) 增加了持物避让、两手相交提示、坡地换位候选和[两位演员分别推箱](contact/README.md)。下文记录五镜头版和原生工程接线。

先打开本机 `~/Documents/ZaojingReview/CinePhysics-1213/core/studio/director02.html`。选交接镜头的“接手落空 · 退手 11 帧 · 缓出”，点击“计算预览”。两侧同步查看第 24、35、36、48 帧。切换背面后重放全段。确认后另存导演作品，回到导演片场打开副本。撤销也要预览和确认，撤销到起点再导出的包与原包逐字节相同。保存试拍记录可保留参数继续编辑。切换文件会开始新的编辑历史。

## 最少接线

Node.js 22.16 以上，从 `MapStudio/physics` 执行 `npm ci` 与 `node --test core/project/project.test.mjs`。测试在内存新建一个有厚度的 GLB 盒子，完成松开、落地、回读、撤销及坏包拒绝，无需作品或引擎。接入方负责展示预览和取得确认。

```js
import {createSession, createTake} from './index.mjs'
import {fromPackage, savePackage} from './core/project/browser.mjs'
import {choices, choose} from './core/project/model.mjs'
import {bake} from './core/studio/bake.mjs'

export async function tryTake(bytes, name, library, confirmPreview) {
  const opened = await fromPackage(bytes, name, library)
  const original = opened.source
  const cache = p => bake(createTake(p), undefined, p)
  const before = cache(original)
  opened.validate?.(before)
  const edit = choices(original)[0]
  if (!edit) return
  const session = createSession(original)
  const candidate = session.propose(choose(original, edit))
  const after = cache(candidate.project)
  if (!await confirmPreview(before, after)) return
  const approved = session.approve(candidate.id)
  return savePackage(approved, after)
}
```

- `bytes` 用 Uint8Array。空采样库 `[]` 可打开无演员、无约束、无烘焙的单个静态 GLB，已有运动只读。此路径按包内包围盒和 Y=0 平面试算。复杂工程需同版本采样，避免把文件里存放的初始位置当成演员动作。
- 演员工程先按 [Player 采集说明](player/README.md) 读出手、骨架和道具。用 [prepare](prepare.mjs) 构建镜头库。原包按 SHA-256 匹配，副本重算后逐字段比对。工程、附件、区间或姿势不一致时退回重新采样。SDK 用米、右手系、Y 向上、四元数 XYZW，写回时翻转 X 并选择连续的 YXZ 角。作品帧从零开始。
- 持有的最后一帧保留原位置。取松开前相邻帧的质心和旋转估算初速度，第一帧自由运动开始由 240 Hz 刚体步进。交接结束帧不计入持有，单手佩戴结束帧计入持有。原清单逐项核验，仅改工程文本和摘要清单。附件内容保持原字节。
- 本地作品、模型、视频、引擎和采样缓存均不随仓库分发。重新打包页面时在输出目录单独安装 `esbuild@0.27.4`、`buffer@6.0.3`、`@noble/hashes@1.8.0`，执行 `node core/studio/build.mjs 输入.take.json 新页面.html 其他.take.json`。命令拒绝覆盖已有文件。

## 验收记录

下表路径相对 `~/Documents/ZaojingReview/CinePhysics-1213/core/`。测试程序中的本机默认输入用于复拍，换机需提供对应工程和采样。

| 步骤 | 证据与限制 |
| --- | --- |
| 三份作品 | [run.mjs](run.mjs) 读取两段 52 帧双人交接和一段 48 帧单人持物。两位演员相对错位 20 厘米，双人第 24 帧接空，第 36 帧松手，第 48 帧触地。单人第 15 帧松手，第 25 帧触地。正式输出在 `project/copy-bJRbtJ/`。 |
| 播放器复核 | [回读和表面检查](player/README.md) 及 [独立解包](verify/README.md)。65 个自由帧与目标位置差均为零，实际 Player 朝向最大差 0.00002022°。12 份附件未变。正反向逐帧回读一致。CPU 运行原播放代码，视频为采样后的检查色重绘。 |
| 松开与残留 | 双人给方手臂增加 6 帧缓出。第 35 至 42 帧四手与道具未见相交。罗盘第 3 至 8 帧、杯子第 6、7、20 帧仍需复核。覆盖作品整帧的手部蒙皮，未检查帧间连续运动、衣袖和躯干。其余退手时间仅采双手和道具。单人改变松手时间后除已采时刻外沿用原版手势。 |
| 工作台 | [assemble.mjs](assemble.mjs) 合并全身采样与接触记录，`project/studio-s0jyf9/` 存放输入。执行 `node core/studio/check-ensemble.mjs 页面.html 副本目录 新验收目录 --native --video`。在 `project/review05/result.json` 中三份浏览器下载与 Node 输出逐字节一致，均通过重开、撤销、重做和损坏输入检查。 |
| 造境浅滩 | [实测与复拍](../grade/live/README.md)。在原地形重新计算走位，沿 Z 移动 75 厘米，触布由 21 帧变为 0 帧，碰箱共 28 帧。换位第 25 帧脚跟偏离目标 25.18 毫米，脚部与箱体仍有穿插。地形用倾斜盒近似，水深固定。保存的是可编辑镜头，暂不回写地图。 |

采集流程和播放器验证依赖本地导演工程。离线工作台用关节点和道具网格示意。引擎无关 SDK 和播放器适配器可独立使用。
