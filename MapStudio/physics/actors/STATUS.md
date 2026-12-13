# 接线与验证状态

2026-12-14 已完成离线工作台、演员求解、采样、导出与独立复核的联合验证。[接口与许可](README.md) · [工作台操作](workbench/GUIDE.md) · [复现命令](workbench/README.md)。

工作目录为 C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/actors/production/，下称 OUT。当前证据位于 OUT/release，工程为 OUT/take.json。上层 final 是修订前的对照存档。OUT/verification 与 OUT/validated 保留中间实验。所有浏览器文件、动作与录制均保存在 C 盘。

- OUT/ActorStudio.html 是浏览器直接打开的离线单文件，OUT/ActorStudio.zip 带有说明、8 份可编辑样本、实际浏览器导出的 48 cm 工程、BVH、主线输入、6 段原速视频及检测数据。53 个文件加校验清单。压缩包 SHA-256 为 `45a3b20c70cda6111c18d7f6a70f2fb4b2077cdfcff16a45d89ed84fc6733c08`。
- OUT/release/tests.txt 记录 47 项通过，失败与跳过均为 0。OUT/browser/check.json 记录 Chrome 断网及禁用 GPU 的实际编辑。打开 38 cm 工程，试调至 48 cm，检查 F71 和 F73，放弃并导出 38 cm，连续调高后确认、撤销确认、重做确认、保存并从文件重开 48 cm。实际 BVH 与共享时间线逐帧比对，最大误差 1.97 × 10⁻¹⁰ m。430 px 宽度无水平溢出。
- `release/projects/checks.json` 核对 6 份保存再读的工程，逐关节误差小于 10⁻⁹ m。复原工程和原工程字节相同。命令行涉及项目提交的测试全部使用独立临时副本。
- [采样](sampling/STATUS.md)、[导出](export/STATUS.md)、[审计](audit/STATUS.md) 各自的初版结果保留用于复现。联合验证改用新的 release 原始帧重新分析支撑窗，历史计划与新计划不混用。

## 主线导入

直接读取 OUT/release/high.json，逐帧使用 actors[tick].joints、bodies[tick]。重算用下例。也可通过 core/take.mjs 的 createTake 载入 OUT/browser/High.take.json。不要将已求解的演员再次作为输入。每帧 19 个关节，最多 20 个球或胶囊，稳定 ID，米，世界空间右手 Y 向上。逐帧 JSON 仅保存轻量通道，重算时 channels.actors[0].proxies 含端点与速度。最终测试用实际 ../core/index.mjs 跳转 0、54、69、210、349、73、523、346、69，关节逐项一致。

```js
import {readFileSync} from 'node:fs'
import {createTimeline} from './MapStudio/physics/core/index.mjs'
import {createSystem} from './MapStudio/physics/actors/index.mjs'
const t=JSON.parse(readFileSync('C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/actors/production/release/high.json','utf8'))
const timeline=createTimeline({fps:t.fps,length:t.raw.length,systems:{actors:createSystem(t.config)},
  sample:i=>({actors:[{id:'lead',joints:t.raw[i]}],bodies:t.bodies[i]})})
const shot=timeline.at(140)
timeline.dispose()
```

## 实测

CMU 14_31 原始 2094 帧，120 Hz，作品 30 fps，帧 0–523 对应原始一基帧 1、5、…、2093。完整保留两次坐下和起身，第二次转向。座面为根据原始髋高布置的盒体，尺寸 0.52 × 0.06 × 0.35 m。脚、掌、肩、髋均为几何代理。没有实测道具位置、受力、蒙皮或手指。

| OUT/release 文件前缀 | 编辑和结果 |
| --- | --- |
| original、low、raised、high | 座面顶高分别 0.38、0.30、0.42、0.48 m。坐撑 69–210、349–446 共 240 帧。右掌 54–70、左掌 63–72 共 27 个掌帧，卸力为 71 和 73。每版坐撑、掌撑和 815 个支撑足帧均到位。抬跟离地时从支撑窗退出。 |
| high | 第 193 帧未适配髋垫相对座面高度最低为 −102.78 mm。适配后支撑期趾垫水平漂移低于 0.1 mm，脚跟最大抬高 52.24 mm，踝水平位移最大 38.22 mm。最大滚转 0.525 rad。髋部水平累计路径 4.2043 → 4.2035 m，平均腿长 0.8476 m。右掌 71 帧距离 1.08 mm，左掌 73 帧距离 0.25 mm，分别于 72、74 帧离盒超过 3 mm。 |
| moved | 演员整体偏移 [0.075,0,-0.035] m，绕 Y 转 0.14 rad。凳子固定，髋部累计路径 4.2043 → 4.1360 m。保留切向滑掌后，原版求解到本版的右手加速度峰值 35.3 → 14.4 m/s²，左手 37.6 → 22.0 m/s²。 |
| pad、back | 0–260 帧窄背垫有 19 个支撑帧，全片宽靠背有 35 个支撑帧。后者第一段由躯干接触，第二段由左肩接触。肩臂绕行后，各代理对两只盒体的最大相交指标小于 0.1 mm。 |
| walk | 项目 BVH 82_08，约 120 Hz，1699 帧每四帧取一，原始地面整体上移 45 mm 后同基线对照。425 帧，最大支撑踝漂移从 17.24 mm 降到 0.1 mm 内，髋轨迹 4.1585 → 4.1570 m，平均腿长 0.8032 m。 |
| jump | 项目 BVH run_leap，CMU 49_04 已裁 0–2.05 s，约 60 Hz，124 帧每两帧取一，作品 62 帧。第 45 帧较低的鞋底仍离地 0.6323 m，髋路径 5.0017 m 不变，平均腿长 0.8423 m。 |
| avoid、pass | 固定球对四个躯干探头的最小间隙由 −3.32 mm 改到 +9.88 mm。移动球第 160 帧触发胸部反应，162 帧位移峰值 71.65 mm。求解后 160–161 帧之间仍穿越胸部和右肩，sweeps 在 161 帧返回区间最小间隙 −229.71 和 −6.63 mm，两个帧端均已分离。 |
| undo | 与 original 逐帧 SHA-256 一致。独立复核、保存再读、回滚恢复与输入只读检查全部通过。 |

## 复核与迭代

每项的 .report.json 保存原始和求解指标，.json 保存原始帧、配置、演员、物体和事件。release/independent 对 12 版共 5266 帧做独立测量，检查 94280 个代理对有限盒间隙。此前宽靠背 F349 骨盆到大腿根的连接长度误差达 11.3 mm，改为绕骨盆转动上身后，全段 18 个骨段相对同帧原动作误差小于 0.001 mm。对靠近支撑面的过渡做平滑，并让空闲手臂离开时逐步回收。此前 F338、439、440、441 肩部帧间擦入最大 0.88 mm，复核时未再出现。F302、304 的站立腿接近伸直，由骨盆分担贴地抬高，walk 和 avoid 的独立检查无提示。

`release/stress.json` 共 15 次、8940 作品帧。23.976、24、25、30、48、60 fps 各测 30 cm 和 48 cm，另有两种走位加改高。14 版均无超过 1 mm 的逐帧代理交叠或支撑未到位。48 fps 版 F89 有掌垫提前接近，48 和 60 fps 版跨凳边时曾出现约 10 mm 大腿擦入。反向走位版 F310–313 曾有 17.63 mm 小腿擦入。增加掌垫提前避让和摆动腿绕髋转向后通过复测。仍有速度及加速度变化提示，尤其是高帧率、叠加走位和 jump 的 F54。负例使用 58 cm 座面、[0.2,0,-0.2] m 偏移和 0.31 rad 转角，检测到 364 个有重叠的帧，保留为 outside 工程。

`release/bvh` 用 Three.js 独立读取高凳、低凳、原版、走位、宽靠背和跳跃 2682 帧，最大世界位置误差 0.000146 mm 以内。浏览器下载与 Node 文本存在 4 个末位差异，最大约 10⁻¹⁰。对下载文件独立读回的 9956 个世界关节点最大误差为 0.00009243 mm。骨轴扭转、手指和最终皮肤均不在此误差范围内。

## 播放与边界

OUT/release 中 edit.mp4 是工作台真实视口的 38 与 48 cm 对照，共 524 帧，定时解码用时 17.472 秒。reverse.mp4 为反面原版、高凳和走位版。back.mp4 为宽靠背环拍。stride、jump、response 分别检查起步避障、腾空和移动球。均使用 CPU 缓存编码，按 30 fps 逐帧定时解码并抽查关键帧，.play.json 记录帧数和用时。反面片首轮机器繁忙，用时 40.58 秒，复播用时 17.68 秒。未做引擎内实时播放或 GPU 抓帧。工作台采用 CPU 深度栅格，辅助片使用画家排序。可见凳腿仅供定位，检测只包含配置的盒体，像素不能作为相交证据。

交付范围为独立运动学适配、连续接触代理与有限碰撞反应。未验证最终蒙皮、自碰撞、双人推挤、动态平衡或刚体反作用。CPU 负载波动较大，报告中的 ms 仅为逐步求解累计值，未包含读盘、前处理、回放和主线复制，不能直接换算成片场帧率。
