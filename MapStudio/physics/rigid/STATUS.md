# 刚体线实测与接入状态

2026-12-13。已完成独立实现、[公共时间线](../core/take.mjs) 的刚体单阶段联测，以及 scene、grasp 到 rigid 的两条接入测试。证据根目录 `C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/rigid`。本轮结果位于 `upstream/review`，旧帧位于 `review`，对照源码位于 `baseline`。本线只改本目录内小型源码和说明，未改工程入口、共享配置、包文件和用户工程，未启动引擎、服务或 GPU。未做全部模块的成片验收。

## 主线接线

- `import {createSystem} from '../rigid/index.mjs'` → `createSystem({bodies,proxies,joints,hz:240,graspCommandsOnly:true})`。同步 step(frame)、snapshot()、restore(state)、dispose()。默认后端 Rapier 3D 0.21.0，Apache-2.0，CPU WebAssembly。可用 backend 工厂替换。安装、接口、单位和研究来源见 [README.md](README.md)。
- scene.rigidInputs 的 bodies 可直接用，检查 skipped，放开自由物体时显式设 mode:'dynamic' 和质量。frame.bodies 仅驱动 kinematic，输出 bodies 给主线按 id 合并。frame.actors 逐帧提供 joints，手球代理例 `{id:'p',actor:'A',joint:'LeftHand',radius:.046}`，加 end 可设胶囊。channels.rigid.proxies 提供物理解算后的位置和目标偏差，宿主负责全身 IK。
- grasp.rigidCommands 输出接 events，允许同帧先放后接。主线同时传入全量 channels 时建议设 graspCommandsOnly:true。仅逐帧目标驱动时省略此选项，不传抓握命令，使用 channels.grasp.constraints 中主手的 bodyTarget。命令及已有握持优先。反馈 rigid.missed、rigid.released 及实际物体位姿给下一帧识别。environment.rigidImpulses 的 rigid.impulse 可放入下一帧 events。
- channels.rigid 内 contacts 的 atEnd 区分帧内碰撞和末子步仍相接。supports 估算竖向法向载荷。joints 的 limit 与 blocked 分开诊断。默认 CCD 保留一次内部计算，外层逐子步读冲量，避免一帧内反弹后漏报。旧快照请由源帧重算，当前签名为 `rigid/2`。

## 复现和结果

1. 按 [README](README.md) 设置环境。执行 `node --test --test-concurrency=1 rigid.test.mjs bridge.test.mjs`，19/19 通过，见 tests.txt。含不可变输入、两实例、握持中 JSON 快照复演、负载、升降台、偏心冲量、手与手对撞、反弹、转轴与导轨、丢失追踪、误抓、移动基座、静止松手、推力预算、实际 scene + grasp 双接口联测。联测通过合成手指闭合触发抓握，不预写抓取帧。
2. `node demo.mjs` 从空内容建立可编辑样本。counter、cabinet 是原版，shift、mass、clear 是单项预览，counterUndo、cabinetUndo 是撤销。每组 .project.json 与 .frames.json 分开，后一份为缓存。撤销重算的整段 SHA-256 分别和原版一致，柜体工程另经文件重开复算。查看 report.json、edits.json 和 geometry.json。所有作品帧号从 0 开始。
3. `node audit.mjs` 对四只手、两人前臂与所有盒体求几何间距，另用定向盒分离轴独立复算薄块穿入。本次求解前后保持原有五个工程、演员动作、物体尺寸与各自配置不变。示意前臂最小净距 0.051 mm（移挡块版 F40）。握持期间掌球到道具表面的最大绝对距离由 2.021 mm 降到 0.179 mm。前臂余量很小，不能推断最终衣袖无穿插。
4. `node timeline.mjs` 从临时空工程预览两组编辑，检验应用前原工程不变。质量和挡块各一组，共八份 `cine/take@1` 存档，原版、改动、撤销、重做均从磁盘重开。整段回放后再跳转 F98、F43、F13、F131 核对。两组撤销均复现原版 SHA-256，重做复现改动版，详见 timeline/report.json。
5. `python -B review.py compare reverse move` 生成 CPU 离线代理回放。compare.mp4 固定全身机位同一输入改前与改后共 396 帧，reverse.mp4 反面与正面同屏 264 帧，move.mp4 运镜复看 264 帧。均为 1280×496、24 fps，已用 FFmpeg -re 完整解码并复查抽帧和关键帧。slow.mp4 为半速片段。新加基座补偿后重算 8 版帧缓存，SHA-256 均与影片使用的帧一致。未录制正式工作台或引擎成片。

| 验证项 | 结果 |
|---|---|
| 原版连锁 | F24 手推首块，最终 8 块倒下 |
| 首块沿 Z 移 216 mm | F27 先碰第 2 块，7 块倒下 |
| 搬运 | 1.2 kg 包裹 F27 拿起，水平移动约 0.30 m，F82 放手。落稳法向载荷 11.772 N |
| 改为 22 kg | 同一握力，未离开台面，F39 滑脱。落稳载荷 215.82 N |
| 铰链、滑轨 | F19 握持，F33 同时受阻，峰值 0.6267 rad、0.2291 m，F82–83 解除阻挡，F96 均已回到下限，F99 松手 |
| 移开挡块 | 铰链和滑轨在 F40 均到上限，峰值分别为 1.190 rad 和 0.415 m |
| 薄块之间逐帧最大穿入 | 原版由 3.832 mm（F34）降至 0.268 mm（F41），首块换位版由 3.698 mm 降至 0.330 mm。两边均为 240 Hz、接触 300 Hz、预测 8 mm |

## 从接触生成到驱动的复核

旧版在 F34 第 10 子步，tile4 和 tile5 流形里的距离仍为 +1.20 mm，子步结束时独立表面查询为 −3.83 mm。该距离是较早的流形数据，内部求解仍按局部锚点计算。用旧代码单独把过滤回调从手扩展到所有动态碰撞体，保持同一输入、尺度、频率和容差，同一对在该子步的表面距离变为 −0.07 mm。未采用改变世界长度单位的方案。

原始子步记录在 recycling-study.txt 首个 lengthUnit 1 段和 filter-study.txt 末个 hook 240 0.008 段。列顺序为作品帧、子步、步前表面距离、接触流形距离、求解接触距离、步后表面距离、求解点数、法向冲量。距离用 mm，冲量用 N·s。该单因素诊断使用独立目录下的 study.mjs 和 hooks.mjs，产品代码不含特定物件的诊断条件。接触回调增加窄相开销，尚无大场景实时帧率结论。

用 `node generalize.mjs "$root/baseline/index.mjs"` 同输入复测 13 组，见 families.json。六组连锁只给首块初始倾角和角速度，厚度 18–65 mm、质量 0.07–1.8 kg、每组 5–7 块，含镜像、偏航和不同初速度。每组由两套独立实例分别按作品帧率和 120 Hz 物理步运行，逐帧断言物体位姿、速度完全一致。每对相邻块首次正冲量时刻按顺序递增，全部倒下。分离轴计算独立于求解器接触事件。

| 测量 | 修改前 | 修改后 |
|---|---:|---:|
| 六组逐作品帧最大穿入范围（24、30、60 fps） | 2.32–8.43 mm | 0.67–0.92 mm |
| 六组逐物理步最大穿入范围（120 Hz） | 3.72–8.43 mm | 0.75–0.92 mm |
| 同步随基座运动，铰链峰值转角（平滑 / 急起步） | 0.750 / 0.521 rad | 0.048 / 0.067 rad |
| 同步随基座运动，滑轨峰值位移（平滑 / 急起步） | 8.41 / 11.47 mm | 0.30 / 4.77 mm |
| 三组静止松手沿重力方向速度绝对值上界 | 0.03576 m/s | 0.00000058 m/s |

基座与手一起运动时，四组目标偏差均低于 2×10⁻¹⁵ m 或 rad，未触发限位。实际偏移仍受惯性和驱动力限制。单独测试 2 kg 无阻尼滑轨负载，在 24 fps 急起步时关闭电机，负载沿轨方向速度保持为零。开启 1、5、10 N 上限时，速度分别吻合推力乘以单帧时长再除以质量。静止松手组涵盖 120、144、240 Hz 以及旋转后的重力与握姿。

所有数字均为代理几何或物理世界实测。该样本一次只能由一个主驱动操纵刚体，不能据此推断人体真实承重、最终蒙皮、手指贴合、腕部姿态、衣物碰撞或任意场景下无穿入。机械受阻的停点来自物理接触，未对演员和道具名称特判。
