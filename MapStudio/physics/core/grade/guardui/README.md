# 工作台试走两侧

打开本地审片包 `project/kit-64MRnV/review/index.html`。列表末尾的“山路试走两侧”有两段原速对照。要继续编辑，在“山路试走两侧”下载穿箱原稿，在同一目录的 `studio.html` 里打开。选择“贴坡 · 试走两侧”，先试自动方向，再选“沿世界 X 轴”。预览前后看同一段的正反面，注意第 69 和 78 帧腿脚与箱子的关系、箱子的最终位置和水面变化。试算需要时间，随时可放弃。确认后另存，原文件不变。

## 编辑器接线

- 走位由[试走两侧 SDK](../portguard/README.md)提供。仅在支持贴坡与脚掌、小腿碰撞的演员和独立箱子上提供选项。左右试走的预算与拒收条件见 SDK。选择自动方向时从当前动作的骨盆轨迹算侧向。选择手动轴时沿世界 X 或 Z 两侧试走。未读取作品标题、路线名或示例特征。
- [后台任务](worker.mjs)在独立工作线程中使用完整物理求解，隔八帧报告进度。只给通过筛选的走位生成视口缓存。同一版本的原作与候选分别校验 SHA-256。线程结束或放弃时丢掉对应结果，迟到的消息不起作用。工作台保留唯一的待确认副本，使用已有会话撤销、重做。
- 标题表示源镜头。原稿的标题、原始走位说明会留在试拍记录中。交互和重算读取演员帧与真实场景状态。另存后可以按新的位置继续调整，历史栈只在当前会话保留。
- 跨 Node 与浏览器重算时使用 [compare.mjs](compare.mjs) 对照。要求人物帧、物体输入和场景数据完全相同。仅对试算统计数字允许小于 1e-9 的差异。实测差异在水波峰值末位，浏览器结果有独立的文件摘要。

## 本机结果与复跑

本地证据根目录为用户文档下的 `ZaojingReview/CinePhysics-1213/core`。目录 `grade/guard-ui28` 有同一镜头的原始、自动拒收、确认、撤销、重做、重开和再试文件，以及 `front.mp4`、`reverse.mp4` 两段 24 帧每秒、各 124 帧的固定机位对照。完整 SDK 实验见 `grade/portguard/run-89PjCr`。本机 X 轴两侧试算、复核和生成预览共 35.66 秒，未达到交互实时求解。缓存后的审片按作品帧率播放。

| 观测 | 原稿 | X 轴横移 80 毫米 |
|---|---:|---:|
| 小腿目标最大穿入 | 141.83 毫米 | 0.89 毫米 |
| 最大穿入发生帧 | 78 | 69 |
| 箱子水平净位移 | 607.4 毫米 | 35.8 毫米 |
| 推箱接触 | 17 帧 | 2 帧 |
| 箱子入水 | 108 帧 | 123 帧 |
| 脚掌穿地峰值 | 0.502 毫米 | 0.564 毫米 |

这条试走大幅减弱了演员推箱。需要大力推动箱子时请保留原稿，另排走位或物件。自动方向因支撑脚跟偏差过大而拒收。工作台的“腿脚入盒”统计有显示阈值，显示零帧仍可有小于 1 毫米的残差。遮挡与穿入应结合反面和几何测量看，当前测量取骨段与碰撞代理，尚未检查最终衣料蒙皮或帧间扫掠。

从 `MapStudio/physics` 运行。以下令 `$root` 为上述证据根目录，按[接收者退手与松指说明](../../project/ease/README.md)的构建命令把目标改为新的 `director28.html`。复跑测试时输出目录应当未使用，私有资料只在本地。

```powershell
$env:TEMP = $env:TMP = "$root/tmp"
$env:MAP_DIST = "$root/dist"
node --test core/grade/portguard/guard.test.mjs
node core/grade/portguard/verify.mjs "$root/grade/port/run-2MjdOs" "$root/grade/portguard/run-89PjCr"
node core/studio/check-ensemble.mjs "$root/studio/director28.html" "$root/grade/portguard/run-89PjCr" "$root/grade/new-review" --guard --video
node core/project/kit/build.mjs "$root" --guard
node core/project/kit/check.mjs "$root/project/kit-64MRnV" --guard
```

审片打包按本轮固定证据目录核验和汇总。若替换新一轮拍摄，应在 `compare.mjs` 指向相应试拍与 SDK 目录再验证。
