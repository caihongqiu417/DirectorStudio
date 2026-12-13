# 画在这一帧 · 持物追改复核

2026 年 12 月 13 日。交付是独立三维试验页、共享 SDK 实测和公共接线建议。未改公共文件，未验证完整工作台从绘图到重开的所有入口。

## 动手试

在 SkillStudio 根目录运行 `node contrib/performance/hand-server.mjs`，浏览器打开 [独立试验页](http://127.0.0.1:49234/)。点「打开」，选择 [painted.skillproject](painted.skillproject)。在「找回画过的地方」里选「手里的剑 · 第 21 帧」，回到刚才改过的那把剑。先圈住它，再从手边画到想要的新长度，点「预览」。试着点「取消」，再画一次，点「采用」「保存」。也可从空白开始。

1. 围着脚下画圈，输入“蓄力的时候就亮这块，蓄完让里面的人飞一点”，点「预览」。把圈画小，文字留空再预览。接着说“蓄力太久了”。采用，点「新的一招」。
2. 在角色身边画圈，说“我想这么转”。预览后说“想要速度更快”，再预览并采用。用时间条或「下一帧」停到第 21 帧。圈住剑，再画个更长的轮廓，说“这把再大点”。也可以只画这两笔。若圈到人，换一帧再画。用「换个角度」「显示范围」检查，按回车也能提交预览。
3. 每次候选建立在眼前的工程上。「取消」退回最后一次采用。要单独放弃尺寸而保留调快的转速，请先采用转速。打开保存的文件后，选笔迹可回到相同节点和帧并重画。这里保留笔迹记录，点击早先的记录不回滚后来采用的数值。

## 看实际结果

本机 [独立输出目录](C:/Users/26349/Documents/SkillStudioDev/contrib/performance/) 中的视频为 30 fps、每条 4 秒、无声。版本对照的镜头、帧段和速度相同。帧号从 0 起算。

- [地面圈三次预览](C:/Users/26349/Documents/SkillStudioDev/contrib/performance/range-trio.mp4) 从左到右依次为最初范围、只画小圈、只缩短等待。[第一笔](C:/Users/26349/Documents/SkillStudioDev/contrib/performance/hand-A-ink.jpg) 和 [两人腾空](C:/Users/26349/Documents/SkillStudioDev/contrib/performance/hand-A-both.jpg) 可对照 [缩小后一人腾空](C:/Users/26349/Documents/SkillStudioDev/contrib/performance/hand-A-one.jpg)。
- [转圈改前和改后](C:/Users/26349/Documents/SkillStudioDev/contrib/performance/turn-pair.mp4) 左右分别为 1 倍和 1.45 倍，均已调快。[固定全身关范围](C:/Users/26349/Documents/SkillStudioDev/contrib/performance/turn-clean.mp4) 和 [反面开范围](C:/Users/26349/Documents/SkillStudioDev/contrib/performance/turn-reverse.mp4) 可对照查看。
- [第 12 帧同时圈到角色](C:/Users/26349/Documents/SkillStudioDev/contrib/performance/hand-B-overlap.jpg) 触发澄清，没有产生候选或改变工程。第 21 帧的 [原尺寸](C:/Users/26349/Documents/SkillStudioDev/contrib/performance/hand-B-before.jpg)、[圈选和重画](C:/Users/26349/Documents/SkillStudioDev/contrib/performance/hand-B-ink.jpg)、[预览](C:/Users/26349/Documents/SkillStudioDev/contrib/performance/hand-B-after.jpg)、[保存重开](C:/Users/26349/Documents/SkillStudioDev/contrib/performance/hand-B-reopen.jpg) 为同一机位。
- 记录见 [输入与候选](C:/Users/26349/Documents/SkillStudioDev/contrib/performance/hand-session.json)、[逐帧核对摘要](C:/Users/26349/Documents/SkillStudioDev/contrib/performance/hand-proof.json)、[公共挂点曲线](C:/Users/26349/Documents/SkillStudioDev/contrib/performance/host-extent.json) 和 [公共 SDK 量尺对照](C:/Users/26349/Documents/SkillStudioDev/contrib/performance/hand-sdk.json)。各片同名 JSON 有逐帧原始数据。

| 地面圈与追改 | 半径 | 生效秒 | SDK 目标 | 角色离地帧 |
|---|---:|---:|---|---|
| 第一笔加原话 | 2.60 m | 1.50 | 2、3 | 46–64 |
| 只画小圈 | 1.56 m | 1.50 | 2 | 46–64 |
| “蓄力太久了” | 1.56 m | 1.05 | 2 | 32–50 |

实体 1 在原点，2 和 3 的地面中心距约 1.40 和 2.30 m。1.05 秒落在第 31 帧与 32 帧之间。2 的最高离地量始终为 0.54964 m。缩圈后 3 在 120 帧中始终为 0。最后一句仅改变 release，其他字段含节点、关联和笔迹做深比较相等。范围触发来自 buildSequence 和实际 WASM。场上小圆显示角色判定半径，SDK 按范围与角色体积相交取目标。没有把角色中心略出圈但其判定体仍压线当成完全在圈外。

| 旋转段 | 改前实长 | 改后实长 |
|---|---:|---:|
| F0–12 | 0.920 m | 0.920 m |
| F13 / F14 | 0.920 m | 1.076 / 1.303 m |
| F15–69 | 0.920 m | 1.334 m |
| F70 / F71 | 0.920 m | 1.303 / 1.076 m |
| F72–119 | 0.920 m | 0.920 m |

转速从 1 调到 1.5 圈/秒，2 秒共 3 圈。作用半径一直为 1.8 m，0.4 秒时目标为实体 2。第 21 帧画长 45%，纯笔迹与带原话产生相同工程。转速采用后预览尺寸，取消恢复原尺寸。重画采用后导出、刷新页面重开并点回笔迹，完整工程和第 21 帧测量相等。重开后又画至当前长度的 86%，预览缩短，取消恢复。除新笔迹与该节点 propScale，所有字段均与加速后相同。逐帧比对改前改后的掌心、根朝向、三人高度、接触记录、可见半径都一致，挂点相对手掌的最大误差为 0 m。实长取可见网格相对掌心沿持物轴的最大伸展量，忽略光晕。

首轮 F0 大圈近边裁切，视场角从 38° 放宽到 41° 后重拍。首轮转圈 F100–104 被时间条钳在 F99。现在时间条至少 4 秒，编码前逐帧断言帧号。原先整段瞬间变大，改为段内头尾各 0.08 秒渐变。复核 F11–15、F69–74 和反面。首轮并行渲染时 Chrome 播放部分片有掉帧，缓存完成后复播。最终 7 条单片和 2 条合屏各 120 帧、Chrome 1 倍速报告丢帧为 0，另复看转圈半速。这里报告的是成片解码，未测工作台即时帧率。

## 给主会话的接线建议

1. 公共 app/props.ts 的 mount 实测在旋转窗外也变大。以原样 HeldProps.update 对同一姿势分别传 1 和 1.45，F10、11、72、73、74 实长比为 1.00787、1.08311、1.20517、1.08311、1.00787。建议改用 [screen.ts](screen.ts) 的 spinScale，保留 actor 世界比例和槽位系数。替换现有两行缩放计算，避免重复乘。用施放相对秒，点位和显示继续共用 mount。

```ts
import {spinScale} from '../contrib/performance/screen.js'
const scale = actor.root.getWorldScale(v()).y * (slot ? .84 : 1) * spinScale(s,time)
```

2. app/view.ts 的 sketchContext 目前给胸口和焦点。单段和组合段在 this.held.update 后保留本帧实际显示的 skill、演员 ID、castStart，在落笔前调用 projectHeld(root,skill,actorId,castStart,作品秒,camera,宽,高,遮挡物)。返回相对画布的 CSS 像素、节点 ID、演员 ID、旋转阶段、施放起点和目标比例，可直接给 contrib/intent 的 FrameInk.blades。SDK drawing 的坐标需再除以绘图区宽高。胸口保留给圈人和转圈判断，建议给道具另传 grip 与 tip 并用 CSS 像素沿握点到端点的方向量伸长量。未选当前节点、阶段外、改帧、改选区、重叠歧义时不沿用先前的量尺。渐变中显示尺寸和目标尺寸不同，建议停到完整展开时再量。
3. [hand-sdk.mjs](hand-sdk.mjs) 用同一组实录笔迹、固定网格末端，把选中节点交给公共 sdk/drawing.ts 的 drawChange。纯笔迹和加上“这把再大点”都只改对应 propScale 和笔迹。从胸口量是 1.35 倍，从握点量是 1.45 倍。这是受控 SDK 对照，公共界面使用的焦点、运镜和转动曲线仍可能影响结果。主会话需自行验证公共入口。独立页走 contrib/intent 的 plan、Session.propose 和工程 ink，不替换 SDK 绘图逻辑。
4. 独立页用简化的固定机位与地面圈，转圈持释放姿势绕根旋转，脚会随根转动，未做换步锁脚。只支持本页三人骨架、脚下圆形范围、选中节点和旋转持物的整体缩放。未接任意图片上传、自由曲线造型、真实多人连续施放或公共成片运镜。中心视线测试只屏蔽中段被挡的情况，不能替代像素级遮挡判定。圈人误选是二维圈内同时存在两种对象，未发现深度绘制异常。

## 复现与依赖

从 SkillStudio 根目录按顺序执行。录像脚本自行启动并释放 49234，请先关闭独立页服务。只验证编辑时给 hand-review.mjs 加 `--quick`，完整录制后再运行 hand-proof.mjs。

```powershell
node node_modules/typescript/bin/tsc -p contrib/performance
node --test contrib/performance/performance.test.mjs
node --import tsx --test contrib/performance/screen.test.mjs
node contrib/performance/hand-review.mjs
node --import tsx contrib/performance/hand-sdk.mjs
node contrib/performance/hand-proof.mjs
node contrib/performance/play.mjs turn-clean turn-before turn-after turn-reverse range-wide range-small range-short turn-pair range-trio turn-after-slow
```

类型检查通过。已有动作回归 10/10，本轮投影、时间边界、遮挡与缩放 4/4。真实鼠标事件、界面按钮、候选、采用、取消、保存重开、重新定位、逐帧对照与合屏校验通过。宿主段外比例仍是待修项。hand.html、hand.mjs、hand-server.mjs 为独立界面和只读本地服务，screen.ts 为可复用接口，screen.test.mjs、hand-review.mjs、hand-sdk.mjs、hand-proof.mjs 和 play.mjs 为测试与回放，painted.skillproject 为三节点四笔迹记录的可编辑工程。

沿用项目已有 Three.js、esbuild、tsx、TypeScript、playwright-core、Chrome 软件渲染、FFmpeg 与 ffprobe。实际阅读 [Three.js Raycaster 源码](https://github.com/mrdoob/three.js/blob/r183/src/core/Raycaster.js) 的 setFromCamera 和 intersectObjects，复用现有 Three 依赖处理投影、地面与遮挡。阅读和调用工程 contrib/intent/drawing.ts、sdk/followup.ts、sdk/drawing.ts、app/props.ts、sdk/kit.ts 与 Session。角色网格、材质、许可和旧动作来源见 [README](README.md)。未引入新外部素材，新增的场地、圆环、笔迹、工程及录像均由本页生成。
