# 刚体线实测与接入状态

2026-12-13。已完成独立实现，按 [公共约定](../core/README.md) 核对接口。只更改本目录的小型源码和说明。证据根目录 `C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/rigid/review`。依赖隔离在上一级的 node_modules。未改工程入口、共享配置、包文件或用户工程。未启动引擎、服务或 GPU。当前 core 只有说明，尚未运行六模块整条镜头链。

## 主线接线

- `import {createSystem} from '../rigid/index.mjs'` → `createSystem({bodies,proxies,joints,hz:240,graspCommandsOnly:true})`。同步 step(frame)、snapshot()、restore(state)、dispose()。默认后端 Rapier 3D 0.21.0，Apache-2.0，CPU WebAssembly。可用 backend 工厂替换。安装、接口、单位和研究来源见 [README.md](README.md)。
- scene.rigidInputs 的 bodies 可直接用，检查 skipped，放开自由物体时显式设 mode:'dynamic' 和质量。frame.bodies 仅驱动 kinematic，输出 bodies 给主线按 id 合并。frame.actors 逐帧提供 joints，手球代理例 `{id:'p',actor:'A',joint:'LeftHand',radius:.046}`，加 end 可设胶囊。channels.rigid.proxies 提供物理解算后的位置和目标偏差，宿主负责全身 IK。
- grasp.rigidCommands 输出接 events，允许同帧先放后接。主线同时传入全量 channels 时建议设 graspCommandsOnly:true。仅逐帧目标驱动时省略此选项，不传抓握命令，使用 channels.grasp.constraints 中主手的 bodyTarget。命令及已有握持优先。反馈 rigid.missed、rigid.released 及实际物体位姿给下一帧识别。environment.rigidImpulses 的 rigid.impulse 可放入下一帧 events。
- channels.rigid 内 contacts 的 atEnd 区分帧内碰撞和末子步仍相接。supports 估算竖向法向载荷；joints 的 limit 与 blocked 分开诊断。默认 CCD 保留一次内部计算，外层逐子步读冲量，避免一帧内反弹后漏报。

## 复现和结果

1. 本目录执行 `node --test --test-concurrency=1 rigid.test.mjs bridge.test.mjs`，16/16 通过，见 tests.txt。含不可变输入、两实例、握持中 JSON 快照复演、负载、升降台、偏心冲量、手与手对撞、反弹、转轴与导轨、丢失追踪、误抓、实际 scene + grasp 双接口联测。联测通过合成手指闭合触发抓握，不预写抓取帧。
2. `node demo.mjs` 从空内容建立可编辑样本。counter、cabinet 是原版，shift、mass、clear 是单项预览，counterUndo、cabinetUndo 是撤销。每组 .project.json 与 .frames.json 分开，后一份为缓存。撤销重算的整段 SHA-256 分别和原版一致，柜体工程另经文件重开复算。查看 report.json、edits.json 和 geometry.json。所有作品帧号从 0 开始。
3. `node audit.mjs` 对四只手、两人前臂与所有盒体求几何间距，另用定向盒分离轴独立复算薄块穿入。首次复看发现前臂穿入包裹，修改可编辑肘部引导，给门增加独立把手形状并调整握点，降低超载滑脱后回追速度。最终五个版本的示意前臂最小净距 1.508 mm（移挡块版 F77），握持期间掌球到道具表面的最大绝对距离 2.021 mm。没有最终蒙皮、手指或腕部验收。
4. `python -B review.py wide reverse move before` 生成 CPU 离线代理回放片。wide.mp4 固定全身同速双画面 396 帧，reverse.mp4 反面与正面同屏 264 帧，move.mp4 运镜复看 264 帧，before.mp4 求解参数对照 132 帧。均为 1280×496、24 fps，已用 FFmpeg -re 完整解码并复查抽帧和关键帧。slow.mp4 为 F24–44 半速片段。输出是诊断渲染，未录制正式工作台或引擎成片。

| 验证项 | 结果 |
|---|---|
| 原版连锁 | F24 手推首块，F37 传至第 8 块，最终 8 块倒下 |
| 首块沿 Z 移 216 mm | F27 先碰第 2 块，7 块倒下 |
| 搬运 | 1.2 kg 包裹 F27 拿起，水平移动约 0.30 m，F82 放手。落稳法向载荷 11.772 N |
| 改为 22 kg | 同一握力，未离开台面，F39 滑脱。落稳载荷 215.82 N |
| 铰链、滑轨 | F19 握持，F35 同时受阻，峰值 0.6267 rad、0.2291 m，F84–85 解除阻挡，F99 松手，F100 均已回到下限 |
| 移开挡块 | 铰链 F43 达 1.19 rad，滑轨 F47 达 0.415 m |
| 参数对照 | 初版 120 Hz、接触 30 Hz、预测 20 mm，F42 最大穿入 16.32 mm。最终 240 Hz、接触 300 Hz、预测 8 mm，F34 的 tile4 与 tile5 仍有 3.83 mm 穿入 |

所有数字均为代理几何实测。该样本一次只能由一个主驱动操纵刚体，不能据此推断人体真实承重、手指贴合、衣物碰撞或任意场景下无穿入。机械受阻的停点来自物理接触，未对演员和道具名称特判。
