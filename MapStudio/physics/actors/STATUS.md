# 接线与验证状态

已可接线，2026-12-13。见 [README](README.md) 的代码、来源许可和复现命令。材料与输出目录为 C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/actors/，下称 ROOT。原始工程为 ROOT/take.json。最终证据在 ROOT/final，first、trial 仅为历史版本。

## 主线导入

直接读取 ROOT/final/high.json，逐帧使用 actors[tick].joints、bodies[tick]。重算用下例。不要将已求解的演员再次作为输入。每帧 19 个关节，最多 20 个球或胶囊，稳定 ID，米，世界空间右手 Y 向上。逐帧 JSON 仅保存轻量通道，重算时 channels.actors[0].proxies 含端点与速度。最终测试用实际 ../core/index.mjs 跳转 0、54、69、210、349、73、523、346、69，关节逐项一致。

```js
import {readFileSync} from 'node:fs'
import {createTimeline} from './MapStudio/physics/core/index.mjs'
import {createSystem} from './MapStudio/physics/actors/index.mjs'
const t=JSON.parse(readFileSync('C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/actors/final/high.json','utf8'))
const timeline=createTimeline({fps:t.fps,length:t.raw.length,systems:{actors:createSystem(t.config)},
  sample:i=>({actors:[{id:'lead',joints:t.raw[i]}],bodies:t.bodies[i]})})
const shot=timeline.at(140)
timeline.dispose()
```

## 实测

CMU 14_31 原始 2094 帧，120 Hz，作品 30 fps，帧 0–523 对应原始一基帧 1、5、…、2093。完整保留两次坐下和起身，第二次转向。座面为根据原始髋高布置的盒体，尺寸 0.52 × 0.06 × 0.35 m。脚、掌、肩、髋均为几何代理。没有实测道具位置、受力、蒙皮或手指。

| ROOT/final 文件前缀 | 编辑和结果 |
| --- | --- |
| original、low、raised、high | 座面顶高分别 0.38、0.30、0.42、0.48 m。坐撑 69–210、349–446 共 240 帧。右掌 54–70、左掌 63–72 共 27 个掌帧，放手为 71 和 73。每一版坐撑、掌撑和 830 个支撑足帧均到位。全片逐帧胶囊对座盒相交指标小于 0.1 mm。 |
| high | 第 193 帧未适配髋垫最大穿入 102.78 mm。适配后前脚掌保持支点，支撑期内趾垫水平漂移低于 0.1 mm，脚跟最大抬高 52.24 mm，踝水平位移最大 38.22 mm。最大滚转 0.525 rad。髋部水平累计路径 4.2043 → 4.2033 m，平均腿长 0.8476 m。 |
| moved | 演员整体偏移 [0.075,0,-0.035] m，绕 Y 转 0.14 rad。凳子固定，髋部累计路径 4.2043 → 4.1358 m。 |
| pad、back | 0–260 帧窄背垫有 19 个支撑帧，全片宽靠背有 35 个支撑帧。后者第一段由躯干接触，第二段由左肩接触。肩臂绕行后，各代理对两只盒体的最大相交指标小于 0.1 mm。 |
| walk | 项目 BVH 82_08，约 120 Hz，1699 帧每四帧取一，原始地面整体上移 45 mm 后同基线对照。425 帧，最大支撑踝漂移从 17.35 mm 降到 0.1 mm 内，髋轨迹 4.1585 → 4.1567 m，平均腿长 0.8032 m。 |
| jump | 项目 BVH run_leap，CMU 49_04 已裁 0–2.05 s，约 60 Hz，124 帧每两帧取一，作品 62 帧。第 45 帧较低的鞋底仍离地 0.6323 m，髋路径 5.0017 m 不变，平均腿长 0.8423 m。 |
| avoid、pass | 将合成球加入真实起步。固定球对四个躯干探头的最小间隙由 −3.32 mm 改到 +9.88 mm。移动球在第 160 帧进入胸部探头，161 帧右肩只在帧间擦过，162 帧反应位移峰值 71.65 mm。 |
| undo | 与 original 逐帧 SHA-256 一致。ROOT/roundtrip/results.json 保存隔离工程预览、提交、撤销、重做、再撤销及拒绝旧预览的检查结果。 |

每项的 .report.json 保存原始和求解指标，.json 保存重新采样所需原始帧、配置、演员、物体和事件。first/review.mp4 在第 332 帧仍有 60.14 mm 髋垫过渡穿入，第 518 帧出现右膝突伸。调整髋高过渡、膝部余量、释放方式后复测。first/wide-pre.report.json 记录宽靠背只看中点时的误判。右掌离开时第 73 帧另查了凳边，整段均用有限盒重新测量。

## 播放与边界

ROOT/final 中 review.mp4 为同机位未适配高凳、高凳和低凳，reverse.mp4 为背面原版、高凳和走位版，orbit.mp4 为走位开关约束。pad.mp4、back.mp4、stride.mp4、jump.mp4、response.mp4 分别检查背垫、宽靠背、起步避障、腾空和移动球。均已 CPU 缓存编码，按 30 fps 逐帧定时解码并抽查关键帧，.play.json 记录解码帧数和用时。未做引擎内实时播放或 GPU 抓帧。可见凳腿仅供定位，检测只包含配置的盒体。代理回放使用画家排序，像素不能作为相交证据。

ROOT/final/test.txt 为 7 项测试，包含真实回放报告和公共时间线。该线交付的是独立运动学适配和有限碰撞反应，未接手全身动力学、蒙皮和手指。CPU 负载波动较大，报告中的 ms 仅为单次 step 累计值，未包含读盘、前处理、回放和主线复制，不能直接换算成片场帧率。
