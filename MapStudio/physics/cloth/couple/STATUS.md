# 双向牵绳接入进展

`demo.mjs` 可用。调用 `demo()` 得 `{config,frames}`，F0–161，30 fps。复用 `../takes.mjs` 两人关节轨迹，左右各一根绳，球形动态道具 weight。画面取 `output().bodies`。设 `config.coupling.enabled=false` 仅断开连接，道具仍受重力和地面约束。

`index.mjs` 已在主线实测。用 `createCoupling(config,items)`，每帧 `begin(frame)`，每子步一次 `predict(h,gravity)`，每轮全部物件结构和接触之后一次 `project(h)`，末轮后 `finish(h)`，柔性体速度由主线按最终位置更新。帧末 `output()` 返回 `{bodies,metrics}`，含 `metrics.{enabled,maxError,peakForce,attachments}`，误差 m，力 N。帧边界调用 `snapshot()`、`restore(state)`。无需重写 frame.bodies。

只在本目录新增源码。证据目录为 C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/cloth/v2/couple/。

主线 `createSystem(config,{createCoupling})` 实跑完成。0.21 kg 球在 F69 升到 0.82549 m，F75 帧末挂点最大间隙 0.01089 mm、最大边伸长 0.402%、连接力峰值估计 4.522 N。关连接 F7 球落地，球心高度 0.125 m。只将质量改为 0.42 kg，F69 球心 0.82002 m，F73 最大连接力估计 7.630 N。演示配置已可渲染。

[五组测试](test.mjs)通过，[复现步骤与来源](README.md)。相同手轨加倍球质量，F75 第一根绳中点移动 8.201 mm。三版各自从 F63 开始前的 JSON 快照恢复，后续共 297 帧完整输出逐项相同。用 `../../core/index.mjs` 跳转 F69、161、75、62、0、120、31，与独立记录一致。从磁盘重开 demo.json 重算，162 帧的 JSON 输出与 track.json 逐项相同。

失重独立测试各 180 帧，30 fps，8 轮，关闭阻尼，无固定点和地面。下表为相对初态的最大误差。各帧连接冲量与刚体动量变化的最大差为 3.89e-13 N·s 以内。

| 系统 | 子步频率 Hz | 总线动量 kg·m/s | 总角动量相对误差 |
|---|---:|---:|---:|
| 绳与球 | 240 | 7.98e-13 | 3.672% |
| 绳与球 | 480 | 2.12e-12 | 1.895% |
| 布与球 | 240 | 6.79e-13 | 0.756% |
| 布与球 | 480 | 1.58e-12 | 0.383% |

离散投影有角动量误差，未验证能量守恒。球由此扩展独占，提供动态挂点与无摩擦水平地面，不含球与其他道具、演员或绳面的碰撞。渲染与原速复核由主线统一进行。

[可修改输入](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/cloth/v2/couple/demo.json) · [求解轨迹](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/cloth/v2/couple/track.json) · [三版测量](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/cloth/v2/couple/results.json) · [失重记录](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/cloth/v2/couple/momentum.json)
