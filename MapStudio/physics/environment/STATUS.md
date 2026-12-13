# 环境交互 · 2026-12-13

已经接入公共 core.createTimeline 并与 rigid 联测。只在 MapStudio/physics/environment 写源码。D 盘初查约 14 MiB 可用。TEMP、TMP、MAP_DIST 和证据根目录均为 C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/environment/。运行说明和许可在 README.md。

## 接线

- Node 同步 createSystem(config)，step、snapshot、restore、readFields。具体探头、地表、采样单位见 README。无运行时依赖，所有网格均可选。channels.environment.impulses 专供主线下一帧反馈，measuredImpulses 是本帧的观测积分。进入主线后不要重复应用水力。道具探头建议提供 mass。
- 新增按需启用的 config.transfer、spray、flex 与 zones。分别在 channels.environment 同名字段读取物质转移、粒子、弯曲和感应信号。zones 按触发人数、载荷和停留时间给出位移或开关信号。当前正在复核扩展示例。

## 已验证

- 10 项基础测试通过。core 与刚体 8 秒联测和快退重放通过，详见 coupling.json。24 fps 逐帧反馈，1.8 kg 球末秒平均浮力 17.728 N，重力 17.658 N。关闭反馈和 6 kg 重球均沉底。144 Hz 参考的 1.8 kg 球末秒平均浮力 17.606 N。24 fps 的末秒峰值速度由初版 0.871 降至 0.267 m/s，仍有离散振荡，未声称强耦合收敛。
- 独立样片原速 24 fps，288 帧。original-fixed.mp4、original-reverse.mp4、bypass-fixed.mp4、undo-fixed.mp4 和 compare-24fps.mp4 已复核。blank.json、edit-log.json、original.json、bypass.json、undo.json 保留编辑过程。每版有逐帧 ndjson 与 report.json。verify.json 对照帧与压痕实测。recheck/ 重算三份逐帧文件，逐一比对哈希通过。
- F10 进入草，F41 开始涉水，F62–90 停步，F112 出水，F108–136 在另一岸留下压痕。F175 再踏软地，F199 再入水，F233 全部出水，F262 离草。走位 z 从 0.14 改为 1.12 m，演员涉水从 105 帧降至 0，F150 压痕深度加权中心跟随平移 0.9793 m。原版与撤销 288 帧 SHA-256 完全相同。
- F48 入水初版浮球 F49 弹出，F59 再入。保持姿态、场景与反向机位不变，只将独立样片的平动积分从 1 步细分为 6 步，浮球 F48 起持续浸入。entry-half-reverse.mp4 为 F43–64 半速循环，左侧 coarse、右侧 original。固定机位调整后两人头脚均在画内。遮挡处用反向机位复查。
- 这是独立 CPU 骨架和网格预览。走位为本次编排，脚与球使用真实逐帧位置和代理形状。代理支撑时段内鞋底到未变形基准面间隙与水平滑移均为 0；压痕按高度场着色。没有 GPU 绘制事件或可供 RenderDoc 检查的深度缓冲，未验证最终模型蒙皮、引擎视口或异形岸线。未改用户工程和共享入口。
