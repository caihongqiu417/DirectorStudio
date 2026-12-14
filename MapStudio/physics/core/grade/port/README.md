# 在另一份造境工程试拍步行

用已保存的造境作品及其对应的交换包，沿真实三角面重算演员步态。输出是可在物理工作台打开的 `cine/take@1`。本目录仅含脚本、参数和说明。原工程、交换包、动作、试拍文件及视频都留在本地。

## 在工作台复核

从输出目录打开 `source-walk.take.json` 的贴坡初稿，预览“用脚掌推物”，零偏移确认后再预览“减少小腿穿插”。确认后与 `0-port.take.json` 的物理输入一致。后续也可直接打开下面任一版。每次修改先比较，再确认，可撤销或重做。

| 可编辑文件 | 相对上一版的修改 | 试拍中出现的接触，帧号从 0 起 |
| --- | --- | --- |
| `0-port.take.json` | 试摆起点 | 挡板 13–15，挂布 25–44，演员触水 43–123，无推箱 |
| `1-port.take.json` | 演员沿世界 X 移动 −0.68 米，物件不动 | 门布均未碰，触水 58–123，小腿推箱 69–70 |
| `2-port.take.json` | 仅将试摆箱中心挪到世界坐标 [−1.885, 0.30, 14.5] 米 | 门布均未碰，触水 58–123，推箱 8–10 和 25–28，箱子在干地 |

第 0 版可点“走向积水边的箱子”。第 1 版挪箱的相对量约为 [+0.015, +0.11400446, −1.90] 米。第 1、2 版的演员输入逐帧一致。`verify.mjs` 按实际工作台编辑函数逐步执行确认、撤销、重做，再比对保存版的系统、帧和动态物件列表。这里验证了编辑函数和视口缓存，未自动点击浏览器界面。

## 复现

在 `MapStudio/physics` 下运行。需 Node、本项目既有物理依赖、同一份保存作品和配套交换目录。先将环境变量 `WALK_OUTPUT` 指向独立输出目录，`MAP_PROJECT` 指向作品，`MAP_EXCHANGE` 指向含 `world.json` 和模型的目录。示例使用本机审片资料中的 `autumn/mountain.zaojing` 与 `engines/autumn/exchange`。

```powershell
node --test --test-concurrency=1 core/grade/port/port.test.mjs
node core/grade/port/run.mjs "$env:WALK_OUTPUT" "$env:MAP_PROJECT" "$env:MAP_EXCHANGE"
# 将 WALK_RUN 设为上一行打印的新 run-* 目录
node core/grade/port/verify.mjs "$env:WALK_RUN"
node core/grade/port/movie.mjs "$env:WALK_RUN"
# 将 WALK_MOVIE 设为上一行打印的新 movie-* 目录
powershell -NoProfile -ExecutionPolicy Bypass -File core/grade/port/play.ps1 "$env:WALK_MOVIE"
```

后两步用于三路同机位对照，需 Windows、微软雅黑、Python 的 Pillow 和带 libx264 的 FFmpeg。上方固定全身机位，下方从反面跟随三路脚跟的共同中心，只保留地面、水、演员、箱子。汇出 `view.mp4`、`check.png`、`realtime.txt` 和逐帧解码摘要。实测 124 帧，24 帧/秒，5.1667 秒，实时解码无掉帧或重帧。抽查第 8、14、26、43、69、115 帧。三路各自预计算用时约 2.7–3.1 秒，播放使用缓存。

### 接入其他场地

`run.mjs` 还可依次追加配置 JSON 和 BVH 文件路径。配置从 `example.json` 复制，按实际地形改基准、朝向、试摆点和水位。最小 Node 调用如下。

```js
import {scene,actors} from './index.mjs'
import {stageWalk} from './core/grade/port/index.mjs'

const map = await scene.loadScene(projectFile, {exchangePath, fps: cfg.fps})
const clip = actors.readBVH(bvhText, cfg.fps, undefined, {startFrame: cfg.startFrame, hz: cfg.hz})
const {project, driven, diagnostics} = stageWalk(map, clip, cfg)
```

`project` 是贴坡初稿，`driven` 已绑定脚掌和小腿。采用右手世界坐标、米、Y 向上、四元数 XYZW。`anchor` 为地面采样点，`yaw` 绕 Y 轴旋转，单位弧度。`motionOffset`、箱、门、布按基准点的局部坐标放置，门布箱的二维参数取局部 X、Z。走位增量、箱中心和积水边界采用世界坐标，边界顺序为最小 X、最小 Z、最大 X、最大 Z。示例只适用于单人连续步行、无其他身体支撑、世界变换为单位矩阵的静态缓坡，地面法线 Y 分量须大于 0.75。换地面编号、超出范围或找不到可靠地面会报错。重新走位从原轨重算，超出范围时请另选区域并重新生成。

## 来源与限制

- 山道原作保留 138 个实例的编号、位置、旋转、缩放。对照 `source.json` 中的原文件摘要和实例表。导入了 30 份几何，试拍只随文件携带局部地形 608 面和路面 568 面，保留各自原面号。其他物件保留几何引用，不能替代完整工程的外观和材质。初始绑定有 83 条缺少可用碰撞形状的提示。最终参加刚体求解的原件是山道、局部地形和一处建筑。
- 演员来自 `82_08.bvh` 第 1080–1695 源帧，每秒 120 帧，每 5 帧取一次。演员、9.8 千克箱、挡板及铰柱、挂布与立柱横杆、积水均为试摆。山道上没有原生水体。水面高 −0.055 米，统一深度 0.125 米。道路用 364 个倾斜盒近似，四周另按原地形采样 330 个盒，试算范围约 6.27 × 7.35 米。未覆盖整张图。
- 每版在原三角面测量 496 个脚跟或脚尖位置，其中支撑期 194 个。目标支撑高度误差低于 0.001 毫米，刚体的脚跟和脚尖最大支撑漂移分别为 0.89、0.73 毫米以内。全段刚体脚掌最深仍低于地面 1.69 毫米。第 1 版小腿推箱冲量 4.07 牛秒，小腿目标入箱 7.65 毫米。第 2 版脚掌和小腿冲量分别为 5.93、5.07 牛秒，目标入箱分别为 1.21、3.97 毫米。实际碰撞代理逐帧最小间隙非负。入箱量按目标骨段与旋转箱测算，未量最终蒙皮或两帧之间的扫掠。箱子也会因重力、初始落定与水域而移动，推箱依据接触冲量判定。
- 失败对照保留在 `rejected.trace.json`。演员沿 X 移动 −0.75 米后，第 78 帧右小腿目标进入箱体 141.83 毫米。受力后的代理与目标可能分离，当前方案无法自动绕开挡路重物。该路线不列为可选预览。
- `layout.json` 记录试摆参数。`report.json` 汇总三路回拖、工作台缓存与独立求解的全帧摘要、耗时和误差。`*-surface.json` 逐点记录原路面高度与面号，`*-port.trace.json` 保留逐帧接触和目标偏差。生成前后均比对原作与原场景对象摘要。脚本只写新的输出目录。
