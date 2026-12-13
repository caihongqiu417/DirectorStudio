# 抓握线

已按 [core](../core/README.md) 的 createTimeline 实测。独立无依赖 CPU 模块 `index.mjs`，输出 `channels.grasp.{owners,constraints,contacts,wrists,freeHandTargets,diagnostics}`、`events`。输入 `body.grips=[{id,position}]`（物体局部米），`actor.hands.right/left={palm,rotation,fingers:{thumb:[...],index:[...]},intent?,targetBody?}` 或 LeftHand/RightHand 等 joints。无显式握点时可读 scene 的 anchors 与交接引用。默认主手 bodyTarget 由 rigid 限力跟随，可传 solve(constraint) 适配。机械交互用 proxyMap 切为自动命令模式，同帧先松再抓。详见 [README](README.md)。

输出根目录 `C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/grasp/`。可复用 `baseline.json` 内两条表演。每条 rows[tick] 的 actors 与 [body] 可直接作为 step 输入，dt=1/fps。check 仅验算。原版、导演标记整段递出意图、撤销分别见 original、edited、undo.grasp.json 及同名 .frames.json，撤销散列相等。report.json 汇总。视频 review-24fps.mp4 为旧片场画面加新识别读数，contact-half.mp4 回放 F17–35。

- 读取 Evidence/PropRecastVerified 正式版和 PropRecastFinal 淘汰候选的四手最终蒙皮，各 2×52 帧，24 fps。正式版第 3 帧识别首个持有，第 24 帧识别两手共同持物，第 26/27 帧给方张手后换主手，相对作者帧晚 2/3 帧。加 offer 意图后两条均在 24 帧换手。接方平移 0.20 m 的代理两条均 F28 报落空。
- 对比 centroid 与 edited，固定掌心的道具目标偏差峰值 27.14/27.33 mm，跟随掌面降到 4.23/5.03 mm。为已知道具位置下的接触残差，不能代表开放预测精度。clearance.json 复算 F17–32，正式片 F24 双手间隙分别 13.208/1.820 mm，整段仍有 4/5 帧双手相交。wrist.json 记录杯子接方 F22–51 真实腕转角与中指根代理。
- integration.json 已验证相邻 scene 导入两件道具的握点与历史读数一致，rigid 接入合成演员与 0.30 kg 方块，F2 抓起、F27 共持、F31 换手、F45 松手、F50 落桌。未改宿主、工程、包配置或共用代码。
- 15 项独立测试和相邻 rigid 的 2 项桥接测试通过。timeline.mjs 对两条历史表演在公共时钟上顺播、跳转回读、撤销和重做，核对事件、逐帧目标和散列，结果见 timeline.json。识别不读取存档的 owner 或交接帧。
- 可编辑避让层 avoid.grasp.json 和原速对比 free-hand-24fps.mp4 仅移动未锁定的手部蒙皮样本。双手相交帧由 4/5 降至 0/0，未新增手与物体的交叉。道具与表演手仍有 19/2 帧相交。最大位移 78.69/48.12 mm，未重算肩肘、衣袖与最终蒙皮，尚不能作为片场角色验收。原片罗盘 F31 的 1001 对含露指对露指 742、露指对手套 259，杯 F30 的 313 对为露指对露指。杯 F32 接方腕世界转角 26.78°、相对前臂 27.50°，未改源腕旋转。
- 测试仅在本机 CPU 上执行。历史画面与代理影片均为 1280×720，FFmpeg 按原速解码并逐帧留摘要，关键帧另作图像复核。未启动引擎、运行既有模型或占用 GPU，未验证新姿态的最终渲染遮挡。受目录范围限制，没有接管工程入口。
