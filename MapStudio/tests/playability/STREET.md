# 从一条街到能绕行的街区

[看街区前后](file:///C:/Users/26349/Documents/ZaojingReview/street-1213-player/after-wHQAsc/index.html) · [看沿街绕行](file:///C:/Users/26349/Documents/ZaojingReview/street-1213-player/after-wHQAsc/06-lanes.png) · [看接门和起坡](file:///C:/Users/26349/Documents/ZaojingReview/street-1213-player/connect-BRr74e/session.mp4)

## 上游输入

[原始示例](player-example.json) 的地形指令只给出 56 米跨度和砂砾材质。编译后同一片区域的 3,136 个测点全部等高。五栋房屋排在主路一侧，入口均解析成关闭状态。只有一条路，木箱一挡，沿道路中心线就断了。装饰植物还按实心道具参与碰撞。地面可以从箱边绕过去，这容易掩盖路网本身的问题。

这条线把内容和工具分开了。

- [地形](landscape.mjs) 给出谷地、两侧山肩、街坊台地、林缘和土层过渡。[街区](district.mjs) 安排后街、两侧巷子、对街院子、磨坊和果园。两条出村路延伸到地图边缘附近。房屋和主路保留原 ID，植被、院墙、坡地、巷子都在工程里可单独选改。只有样例把几株门前花草改成非实心。原始文件保留供对照。
- [接街](../../sdk/playability/frontages.ts) 从选中的门框、朝向、末级台阶和附近地面道路计算短接路，检查路幅、障碍、水、坡度、门洞净空和进出。接路用建筑 ID 约束末端。贴着街面的台阶只开门。没有合适方案时返回空数组，绝不旋转房屋、推开邻居或自动解锁。
- [起坡](../../sdk/playability/terrain.ts) 量出路肩、占地、水边、已有地形和保护区所留的空地。坡面长轴沿附近路线，半径受空地和项目范围限制。只插入一块可编辑的抬升地形。重新编译若改变已有物件位置或散布实例，就缩小范围重试。水位与坡度按采样判断，窄小地形仍需现场复核。
- [移障](../../sdk/playability/repair.ts) 同时检查两点直线和同一条普通道路上对应的微弯中心线。旧预览让开了直线，箱角仍压着弯道。新预览只侧移被选物件，并复查已有规则。跨路、回头弯等情况不套用同路段的计算。

样例内容是手工设计的街区，通用接口只根据空间和选择生成提案。现有地图不会自动增加房屋和道路。其他并行线的生成器、主工作台和宿主未改。

## 复测方法与读数

右手坐标，地面 XZ，Y 向上，长度为米。行人半径 0.28 米、身高 1.75 米、步高 0.48 米。两点为 [−4, 0] 和 [4, 0]。街道导航的分辨率为 0.125 米。方格步长 1 米，外扩 8 米。地形在同一 56 × 56 米范围每米取样一次。新版完整工程跨度为 84 米。地形最高最低差包含山体，不能当作路面高差。

| 检查 | 原街 | 新街 |
| --- | --- | --- |
| 同区域地形高差 | 0 米 | 15.00 米 |
| 室内至街道再返回 | 0 扇可通的门 | 7 户全部通过，一户台阶直达，六户有接路 |
| 主街木箱挡路时沿街往返 | 不通 | 经后街单程 50.929 米，最窄 1.943 米 |
| 同时封后街 | 无备选 | 经果园单程 71.124 米，最窄 1.680 米 |
| 再封果园 | 无备选 | 沿街双向不通，放弃第三处阻断恢复 |
| 只移开主街木箱后 | 无环线 | 双向环线两条，主街单程 8.033 米 |

[同区采样](file:///C:/Users/26349/Documents/ZaojingReview/street-1213-player/district-svAgFM/same-area.json) · [原街数据](file:///C:/Users/26349/Documents/ZaojingReview/street-1213-player/district-svAgFM/before.json) · [新街数据](file:///C:/Users/26349/Documents/ZaojingReview/street-1213-player/district-svAgFM/after.json)

[独立检查](district-check.mjs) 从磁盘重开确认过的工程。室内验证逐级过台阶，最远每步 0.075 米，连走至道路中心再原路返回，共 1,264 次 SDK 步进。导航另查各门口从起点可达、接街往返。路网回放用 `replayWalk`，保留误差，不在转角重新放置人物。新增六条非门前道路均分别按起点、中点、终点双向走过，避免最短路线悄悄改走别处。外出山路和果园路采用公共 `defaultGradeLimit`，升高与水平距离之比为 0.18。

果园路自身长 53.227 米，高差 2.394 米。初次直接随地形铺设时最陡 43.70°，路旁水桶让最窄处只剩 0.795 米。约束道路纵坡并调整样例水桶后分别为 10.204° 和 1.680 米。[中途的实测记录](file:///C:/Users/26349/Documents/ZaojingReview/street-1213-player/district-Ge73jP/after.json)

主街原始直线被挡时，格网从箱旁绕行 12 米。勾选沿街时走完整条后街。侧移木箱 1.179745 米后，直线 8 米和中心线 8.033 米均可通过。中心线最窄处约 0.560002 米，刚超过人物直径，几乎没有余隙。只满足最小位移目标。想留更宽位置时，用路线规则的 `minWidth` 指明要求。

## 独立入口实测

[本机街景预览](http://127.0.0.1:4025/?example=preview&sceneCache=on) · [10.6 秒原速试走](file:///C:/Users/26349/Documents/ZaojingReview/street-1213-player/playback-3zBpUi/walk-cached.mp4) · [从俯瞰到保存重开的原速实录](file:///C:/Users/26349/Documents/ZaojingReview/street-1213-player/after-wHQAsc/session.mp4) · [原街工程](file:///C:/Users/26349/Documents/ZaojingReview/street-1213-player/before-Tc0QAx/street.zaojing) · [新街工程](file:///C:/Users/26349/Documents/ZaojingReview/street-1213-player/after-wHQAsc/street.zaojing) · [移箱后工程](file:///C:/Users/26349/Documents/ZaojingReview/street-1213-player/after-wHQAsc/cleared.zaojing)

1. 在空工程点「体验街景」，或直接进预览链接。确认以后人物自动试走。左上角指南针俯瞰街区，底部准星回到两点，右上立方体切换碰撞。弯箭头能从箱旁绕行。省略号里勾「只沿街道和小路找路」，点路线图标就能看人物绕过后街。取消勾选后，点击四向箭头预览移箱。
2. 实录中先在预览直走，切回原版再次被挡，放弃并另存。下载的世界与原版完全相同。第二次预览后确认，保存并在新页面打开。载入同工程的测量文件复算，只有木箱位置变化。预览、对照、重开三次相机均与第一次停下时相同。旧版的准星会把相机推入近处树冠，现与开场用同一取景距离。四个原街和新街的对照角度采用相同眼点、目标、视场和宽高比。屏幕投影 x、y、w 行差值全为零。跨度改变使远裁面从 448 增至 672 米，深度行单列。
3. 另开之前保存的 23 节点旧街。尺笔里的门图标点房屋，先对照并放弃，再接街确认。山图标点空地确认后另存。新加一条门前路和一块缓坡，原屋开门，重开后共 25 节点。[旧街接线与起坡实录](file:///C:/Users/26349/Documents/ZaojingReview/street-1213-player/connect-BRr74e/session.mp4) · [重开工程](file:///C:/Users/26349/Documents/ZaojingReview/street-1213-player/connect-BRr74e/reopened.zaojing)
4. [封后街的工程](file:///C:/Users/26349/Documents/ZaojingReview/street-1213-player/closures-xaWue3/garden.zaojing) 配套 [沿街测量文件](file:///C:/Users/26349/Documents/ZaojingReview/street-1213-player/closures-xaWue3/garden.json)。打开后在省略号中载入规则复测。第二、三处阻断由 SDK 脚本在浏览器保存的原工程上追加，第二处确认后从磁盘重开，第三处只预览并放弃。保持木箱不动。[五次路线读数](file:///C:/Users/26349/Documents/ZaojingReview/street-1213-player/closures-xaWue3/checks.json)

独立浏览器测试使用 Chrome 与 SwiftShader 软件渲染，1440 × 900。完整实录按实际时间戳编码为每秒 20 帧，约 126.1 秒，源图平均 14.36 张/秒。旧街接线实录约 7.0 秒，源图平均 11.85 张/秒。实录打开静态场景缓存，人物有接触阴影。10.6 秒短片沿用同一世界、开场机位与行走逻辑，在默认完整渲染下离线每 0.05 秒取一帧，共 212 帧，按每秒 20 帧播放。文件名沿用录制脚本的 `walk-cached.mp4`。帧号从 0 开始，第 33 帧停下，第 45 帧从原点开始绕行，第 200 帧到达。帧率是作品播放速率。未测硬件 GPU 性能，未请求模型，未启动 Unity 或 Unreal。人物沿后街的过程有浏览器实录，逐户与果园封路是 SDK 步行验证。

[逐帧足点](file:///C:/Users/26349/Documents/ZaojingReview/street-1213-player/playback-3zBpUi/film.json) · [界面与设备](file:///C:/Users/26349/Documents/ZaojingReview/street-1213-player/after-wHQAsc/review.json) · [工程和离线对比页复核](file:///C:/Users/26349/Documents/ZaojingReview/street-1213-player/after-wHQAsc/verification.json) · [65 项测试](file:///C:/Users/26349/Documents/ZaojingReview/street-1213-player/village-suite.txt) · [独立类型检查](file:///C:/Users/26349/Documents/ZaojingReview/street-1213-player/review-standalone.txt)

## 接入

工作台的 [Worker](../../app/playability/worker.ts) 和 [视口](../../app/playability/Workbench.tsx) 实际调用同一套 SDK。主线程在自己的工程会话中接入两个拾取动作和一个寻路开关即可。以下示例相对于 `app/playability/`。项目修改一次只提案一个动作，异步返回时校验发起时的 revision。测量规则和工程分开保存。

```ts
import {compile, walker, type Session, type XZ} from '../../sdk/index.js'
import {planFrontages, planLandform, evaluatePlaySpace} from '../../sdk/playability/index.js'
import {twoPoints} from './probe.js'

function inspect(session: Session, a: XZ, b: XZ) {
  const site = compile(session.world)
  const rules = twoPoints(session.world, [a, b], {
    radius: walker.radius, spacing: 1, margin: 8, maxRelative: .1, alongRoads: true
  })
  return {rules, report: evaluatePlaySpace(site, rules)}
}

function preview(session: Session, pick: {building: string} | {hill: XZ}) {
  const revision = session.revision
  const site = compile(session.world)
  const ops = 'building' in pick ? planFrontages(site, [pick.building]) : planLandform(site, pick.hill)
  if (ops.length) return session.propose(ops, '查看改动', revision)
}
```

在旧街工程点房屋时传 `{building:'hall'}`，点空地时传 `{hill:[0,8]}`。玩家点移障时用 `suggestRepair(site, rules, routeId, blockerId)` 取同类操作数组。预览显示 `compile(draft.world)`，对照显示 `compile(session.world)`。确认才执行 `session.approve(draft.id)`，放弃执行 `session.discard(draft.id)`。保存只读取无预览时的 `session.world`。只有应用层负责读写文件、显示模型、相机和交互。主工作台需把所选 ID、世界坐标、当前工程和预览状态传给同一流程，不另存第二份世界。

## 复跑

在 `MapStudio` 下运行，使用现有依赖、本机 Chrome 或 Edge、ffmpeg 和 ffprobe。服务可复用时用本线地址。服务已退出时，在另一个终端设好同一组目录环境变量后运行 `node tests/playability/serve.mjs`，将下方地址更换为输出的空闲环回地址。复测文件保存在新目录，原版输入不改。实际测试时全项目 TypeScript 曾在 `app/sets` 和 `sdk/minisets` 报错，未修改这些文件，最终全项目检查退出码为 0。

```powershell
$env:PLAY_REVIEW = Join-Path ([Environment]::GetFolderPath('MyDocuments')) ('ZaojingReview/street-' + [guid]::NewGuid())
$env:TEMP = Join-Path $env:PLAY_REVIEW 'cache'
$env:TMP = $env:TEMP
$env:TSX_DISABLE_CACHE = '1'
New-Item -ItemType Directory -Path $env:TEMP -Force
$env:PLAY_URL = 'http://127.0.0.1:4025/'
$fixture = Join-Path $env:PLAY_REVIEW 'village.json'
Invoke-WebRequest ($env:PLAY_URL + 'walk-example.json') -OutFile $fixture
node node_modules/typescript/bin/tsc --noEmit --incremental false
node --import tsx --test --test-concurrency=1 tests/playability/*.test.ts tests/entrances.test.ts tests/navigation.test.ts
function Invoke-StreetCapture([string[]]$Options) {
  $lines = node @Options
  if ($LASTEXITCODE -ne 0) { throw ($lines -join [Environment]::NewLine) }
  return $lines[0]
}
$original = 'tests/playability/player-example.json'
$review = 'tests/playability/street-review.mjs'
$sdk = Invoke-StreetCapture @('--import','tsx','tests/playability/district-check.mjs',$original,$fixture)
$old = Invoke-StreetCapture @($review,'before',$original)
$new = Invoke-StreetCapture @($review,'after',$fixture,$old)
$change = Invoke-StreetCapture @($review,'connect',(Join-Path $old 'street.zaojing'))
node tests/playability/district-report.mjs $old $new $change
node tests/playability/street-verify.mjs $sdk $old $new $change
node --import tsx tests/playability/street-closures.mjs $new
node tests/playability/player-film.mjs --film-only
```

## 设计资料

[Émilien 等的村落生成研究](https://perso.liris.cnrs.fr/egalin/Articles/2012-villages.pdf#page=5) 把地形、道路和地块放在一起考虑，本轮用来检查街道与门前空间的关系。[Epic 地形样条文档](https://dev.epicgames.com/documentation/unreal-engine/landscape-splines?application_version=4.27) 区分路幅与两侧过渡，启发了起坡时对路肩的保护。[Godot Road Generator 开源实现](https://github.com/TheDuckCow/godot-road-generator) 为路段和连接的编辑方式提供参考。实现沿用现有世界格式、编译、道路和导航。
