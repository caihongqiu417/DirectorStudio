# 在街上试走

此页记录第一版街景。当前独立入口将原始的 `player-example.json` 交给 [district.mjs](district.mjs) 生成街区预览。新版对照、工程与接线见[街区实测](STREET.md)。

[看 10.6 秒试走](<C:/Users/26349/Documents/ZaojingReview/play-scene-1212-b/playback-Kdt9Bc/walk-cached.mp4>) · [完整操作与同机位滑动对照](<C:/Users/26349/Documents/ZaojingReview/play-scene-1212-b/walk-NXHXpK/index.html>) · [碰撞实机图](<C:/Users/26349/Documents/ZaojingReview/play-scene-1212-b/walk-NXHXpK/05-collision.png>) · [可继续编辑的已确认工程](<C:/Users/26349/Documents/ZaojingReview/play-scene-1212-b/walk-NXHXpK/cleared.zaojing>)

玩家从地面点出起点和终点。人物按实际位移迈步，碰到障碍就停下。弯箭头让人物沿已测出的通路绕行。立方体切换碰撞视图，同一机位保留贴图、人物和地面，在阻挡物旁描出暖色细边，脚边短弧对应角色半径。地面两道短痕标出这一次的接触位置。省略号内可查看距离、净宽、双方资源差，以及其他试走方式。按钮支持鼠标悬停名称、键盘焦点和读屏。

## 启动和接线

在 MapStudio 目录执行 `node tests/playability/serve.mjs`，打开打印的环回地址。根路径从一个空工程开始。`?example=preview` 打开待确认的石板街，点「确认修改」后人物开始试走。`?view=plan` 进入俯视测量。在侧栏展开测量设置可调整人物半径。街景内容是测试工程的编辑指令，导入、修复和确认均经过工作台的 Session。用户可以放弃修改、回看原版、保存已确认工程并在新会话继续编辑。[可编辑示例输入](player-example.json) · [独立入口](serve.mjs)

独立入口实际挂载以下组件。没有示例包的接入方可省略两个属性。主工作台如果已有 Session，继续复用主工作台的工程所有权，按下方接口传入视口快照。

```tsx
import { PlayWorkbench } from './playability/Workbench.js'

root.render(<PlayWorkbench exampleUrl="/walk-example.json" initialExample={true}/>)
```

`PlayScene` 的 `site` 为 `compile(session.world)`；处于修改预览时传入 `compile(session.preview.world)`，对照原版仍传已确认的 `session.world`。使用 `twoPoints` 将玩家落点变为独立规则。下例在 SDK 侧得到和独立工作台相同的检查输入和修复候选。Worker 在独立入口实际运行这组调用。坐标 XZ、Y 向上，长度单位为米。三维试走速度 1.55 米/秒，沿步行实际距离采样骨骼姿态。

```ts
import { compile } from '../../sdk/index.js'
import { evaluatePlaySpace, suggestRepair } from '../../sdk/playability/index.js'
import { twoPoints } from './probe.js'

const site = compile(session.world)
const rules = twoPoints(site.world, [[-4, 0], [4, 0]], {
  radius: 0.28, spacing: 1, margin: 8, maxRelative: 0.1
})
const report = evaluatePlaySpace(site, rules)
const blocked = report.routes.find(r => r.directFailure?.blocker)
function previewChosenRepair() {
  if (!blocked?.directFailure?.blocker) return
  const ops = suggestRepair(site, rules, blocked.id, blocked.directFailure.blocker)
  if (ops.length) return session.propose(ops, '移开挡路物件', session.revision)
}
```

完整的 `suggestRepair` 调用、确认与放弃流程见 [SDK 接线](HANDOFF.md#sdk-及接线) 和 [独立 Worker](../../app/playability/worker.ts)。主工作台需要发布 worker 产物、提供 `/walk-actor.glb` 和公共 `/data/` 素材静态端点，并在本身的工具入口挂载试走视口。现有独立服务只读本机素材，打包在内存完成。[视口属性与实现](../../app/playability/Scene.tsx) · [工作台调用](../../app/playability/Workbench.tsx)

碰撞视图参考 Epic 用 Player Collision 定位会挡住人物的物件，以及用 Show Flags 单独开关碰撞的做法。在本线，代理轮廓来自公共编译器，人物通过同一编译结果的 `walk` 试走。角色与动作读取工作区已存在的 Quaternius CC0 资源。地图规则、寻路和修复候选独立于 React、人物资产和宿主。[Epic Player Collision](https://dev.epicgames.com/documentation/en-us/unreal-engine/viewport-modes-in-unreal-engine#playercollision) · [Epic Show Flags](https://dev.epicgames.com/documentation/en-us/unreal-engine/viewport-show-flags-in-unreal-engine) · [模型来源和许可](../../../SkillStudio/public/actors/Quaternius.txt) · [空间评估论文与开源实现](HANDOFF.md#方法依据)

## 复跑

```powershell
Set-Location -LiteralPath 'D:\Cdev\DirectorStudio\MapStudio'
$docs = [Environment]::GetFolderPath('MyDocuments')
$env:PLAY_REVIEW = Join-Path $docs ('ZaojingReview\player-' + [guid]::NewGuid())
$env:TEMP = Join-Path $env:PLAY_REVIEW 'cache'
$env:TMP = $env:TEMP
$env:TSX_DISABLE_CACHE = '1'
New-Item -ItemType Directory -Path $env:TEMP -Force | Out-Null
node node_modules/typescript/bin/tsc --noEmit
node --import tsx --test --test-concurrency=1 tests/playability/*.test.ts tests/navigation.test.ts
node tests/playability/player-review.mjs
node --import tsx tests/playability/player-film.mjs
```

如果复测机上的旧集市工程位置不同，设置 `PLAY_OLD` 指向已确认的集市工程。交付中保留了原工程的副本。`player-review.mjs` 录制从空地实际摆物、检查街景、修改、重开并再试走已有地图的过程。`player-film.mjs` 做静景缓存对照、遮挡检查与独立固定步长片段。`player-report.mjs <实录目录> [逐帧片段]` 为这次录制生成离线查看页。两份录像的时间基准分开记录，实测数字见下方。

## 实测范围

10.60 秒动作短片另在已运行的本线服务上，以默认完整渲染实际取景，按固定 0.05 秒推进。前 45 帧拍直走与停步，后 167 帧拍绕行到达，实际采集 212 张 1440 × 900 视口帧。按作品的 20 fps 编码，ffprobe 核对帧数、时长和分辨率，ffmpeg 完整解码通过。可从 `film.json` 逐帧核对足点和操作；这属于离线原速动作回放。[逐帧足点](<C:/Users/26349/Documents/ZaojingReview/play-scene-1212-b/playback-Kdt9Bc/film.json>) · [验证记录](<C:/Users/26349/Documents/ZaojingReview/play-scene-1212-b/playback-Kdt9Bc/verification.json>)

最终街景有 23 件独立对象。在 1440 × 900 的 Chromium 159.0.8154.58 中，默认 HUD 收起后实际常驻文字只有工程名。脚点 (-1.4803, 0.055, 0) 在箱边停住。切换碰撞层，前后两张实机图具有完全相同的相机和脚点。方格绕行长 12 米，沿途中心最窄 1.394 米，绕行长度是直线的 1.5 倍。点弯箭头实际走到 (4, 0.055, 0)。玩家选择预览后只有箱子平移约 1.179 米。对照原图再走会停下，放弃后的整个 World 与修改前相等。再次预览、确认、保存、重开并恢复同组规则后，直走 8 米到达，路线最窄 0.636 米。页面错误和外部请求均为零。[最终实机操作、脚点和机位](<C:/Users/26349/Documents/ZaojingReview/play-scene-1212-b/walk-NXHXpK/player-review.json>) · [测量前](<C:/Users/26349/Documents/ZaojingReview/play-scene-1212-b/walk-NXHXpK/blocked.json>) · [测量后](<C:/Users/26349/Documents/ZaojingReview/play-scene-1212-b/walk-NXHXpK/cleared.json>)

实际操作录像长 554.73 秒。CDP 连同停留、等待和计算时间平均收到 0.229 帧/秒，按真实时间戳编码为 20 fps、11,095 帧。同一工作台另从空工程点地面摆出障碍并保存；重开已有河湾集市后，角色在木桩旁的 (15.70, 0.055, −6) 停住，绕到 (20, 0.055, −6)。该轮录制早于最后的杯子尺寸和远景布置调整，街景有 19 件对象。两轮工程分别保留。[最终街景操作实录](<C:/Users/26349/Documents/ZaojingReview/play-scene-1212-b/walk-NXHXpK/session.mp4>) · [空工程与旧集市复测](<C:/Users/26349/Documents/ZaojingReview/play-scene-1212-b/walk-dV3Jva/player-review.json>) · [空地摆物工程](<C:/Users/26349/Documents/ZaojingReview/play-scene-1212-b/walk-dV3Jva/from-empty.zaojing>) · [已有集市工程](<C:/Users/26349/Documents/ZaojingReview/play-scene-1212-b/walk-dV3Jva/existing.zaojing>)

类型检查通过。玩法、角色与公共导航回归 40 项全部通过。原速步态分别用 10、24、60 fps 推进，并在蒙皮模型的支撑段采样鞋底与前掌。34 份规则案例和各自的工程可从总交接中的矩阵索引重开。[回归实测日志](<C:/Users/26349/Documents/ZaojingReview/play-scene-1212-b/hud-regression/tests.txt>) · [矩阵与重开](HANDOFF.md#俯视测量与规则矩阵)

同版本 23 件街景、同机位绕行、同一台 CPU 软件渲染，在运动段测到默认完整绘制的帧间隔中位数 5,317.5 毫秒、P95 为 5,817.4 毫秒，16 个样本。实验缓存的帧间隔中位数 224.3 毫秒、P95 为 405 毫秒，33 个样本。中位间隔折算分别约为 0.19 和 4.46 帧/秒，CPU 实时试玩未达到 20 fps。离线短片保留了每个作品帧的姿态与停留时间。[同机位速度记录](<C:/Users/26349/Documents/ZaojingReview/play-scene-1212-b/playback-MHEaj9/speed.json>)

独立本机入口、SDK、Web Worker、真实 WebGL2 场景、浏览器控件与工程重开均可独立运行。三维验收使用 CPU SwiftShader。公共主界面接线、独立显卡帧率及 Unity、Unreal 宿主均待相应主线验证。导航使用编译器的几何代理。桥下净空出现过渲染网格与该代理读数不一致，公共层和实验改动的实际差异见[同桥交叉复测](BRIDGE.md)。

默认视口完整绘制场景。早期在 CPU 上试验的分层缓存会漏街景或让人物透过墙。现有 `?sceneCache=on` 实验选项保存静态 HDR 颜色和深度，按角色当前帧重新绘制人物、透明层与接地阴影。完整路径另绘制角色的动态投影。最终回归复测同一对墙后的角色，躯干 15 × 15 像素区域在两种模式中与空景之差均为 0，走出墙后 225 个像素全部变化。转回机位、移开与放弃也经过实图比对。画面验收记录的是浏览器软件 WebGL 的帧与像素，未抓取 Unity 或 Unreal 的 RenderDoc 帧。[逐像素遮挡实测](<C:/Users/26349/Documents/ZaojingReview/play-scene-1212-b/playback-geDVaw/coverage.json>)
