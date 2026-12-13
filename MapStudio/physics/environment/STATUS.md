# 环境交互 · 2026-12-13

已经接入公共 core.createTimeline 并与 rigid 联测。只在 MapStudio/physics/environment 写源码。D 盘初查约 14 MiB 可用。TEMP、TMP、MAP_DIST 和证据根目录均为 C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/environment/。运行说明和许可在 README.md。

## 接线

- Node 同步 createSystem(config)，step、snapshot、restore、readFields。具体探头、地表、采样单位见 README。无运行时依赖，所有网格均可选。channels.environment.impulses 专供主线下一帧反馈，measuredImpulses 是本帧的观测积分。进入主线后不要重复应用水力。道具探头建议提供 mass。
- 新增按需启用的 config.transfer、spray、flex 与 zones。分别在 channels.environment 同名字段读取物质转移、粒子、弯曲和感应信号。zones 按触发人数、载荷和停留时间给出位移或开关信号。所有层均纳入快照。

## 扩展复核

- 39 项通过，0 失败，0 跳过，详见 combined/tests.log。覆盖 0.3、1、3.7 倍旋转感应区，擦角落空，单帧进入退出，两脚按一人计数，延迟开关，位置改动，撤销，断追踪，回退，以及与刚体分开的材料和弹性响应。运行命令在 [README](README.md) 的两个工程小节。
- 户外对照 interactions-24fps.mp4（上方 cross，下方 aside），反面运镜 cross-reverse.mp4。24 fps，12 秒。cross.json、aside.json、returned.json 是 core.createTake 可读的原版、平移 0.98 m 和撤销工程。三份都按 24 fps 的实际世界轨迹驱动。cross 的 13 次湿印、4 次泥印、452 粒发射、枝条与挂件峰值 194 和 364 mm，F136 开启踏板、F180 关闭。aside 为 0 次湿印、7 次泥印、127 粒发射，两处偏移为 0，踏板未开启。两版预算均无丢弃。撤销完整 288 帧哈希等于原版，四个时间点回退一致。见 interactions.json。粒子单项重算与组合演示的采样和接收面不同，分项数据见各模块说明。
- 室内对照 workshop-24fps.mp4（上方 print，下方 solo），24 fps，7 秒，左为双人全身，右为手部俯视。print.json、solo.json、restore-print.json 与 workshop-report.json。没有水面、草地或软地面，沿用同一套探头、材料转移和感应区。F40、F60 两次落印初始覆盖度分别约 49% 和 24%，F104 冲洗后再次按下未留下第三印。共同按压在 F42、F62 两次开启，F50、F71 关闭。只改助手手落点后无共同触发，原落印逐项相同。撤销 168 帧完整哈希与原版一致。
- 两组都是测试副本，使用公共 createSession 生成候选和撤销预览，不写用户工程。可编辑源、CPU 视频和数值轨迹保留在输出根目录。新层为单向响应，感应区输出信号，接入方决定如何驱动布景。没有手指蒙皮或对悬挂物的反作用力求解。

## 已验证

- 10 项基础测试通过。core 与刚体 8 秒联测和快退重放通过，详见 coupling.json。24 fps 逐帧反馈，1.8 kg 球末秒平均浮力 17.728 N，重力 17.658 N。关闭反馈和 6 kg 重球均沉底。144 Hz 参考的 1.8 kg 球末秒平均浮力 17.606 N。24 fps 的末秒峰值速度由初版 0.871 降至 0.267 m/s，仍有离散振荡，未声称强耦合收敛。
- 独立样片原速 24 fps，288 帧。original-fixed.mp4、original-reverse.mp4、bypass-fixed.mp4、undo-fixed.mp4 和 compare-24fps.mp4 已复核。blank.json、edit-log.json、original.json、bypass.json、undo.json 保留编辑过程。每版有逐帧 ndjson 与 report.json。verify.json 对照帧与压痕实测。recheck/ 重算三份逐帧文件，逐一比对哈希通过。
- F10 进入草，F41 开始涉水，F62–90 停步，F112 出水，F108–136 在另一岸留下压痕。F175 再踏软地，F199 再入水，F233 全部出水，F262 离草。走位 z 从 0.14 改为 1.12 m，演员涉水从 105 帧降至 0，F150 压痕深度加权中心跟随平移 0.9793 m。原版与撤销 288 帧 SHA-256 完全相同。
- F48 入水初版浮球 F49 弹出，F59 再入。保持姿态、场景与反向机位不变，只将独立样片的平动积分从 1 步细分为 6 步，浮球 F48 起持续浸入。entry-half-reverse.mp4 为 F43–64 半速循环，左侧 coarse、右侧 original。固定机位调整后两人头脚均在画内。遮挡处用反向机位复查。
- 这是独立 CPU 骨架和网格预览。走位为本次编排，脚与球使用真实逐帧位置和代理形状。代理支撑时段内鞋底到未变形基准面间隙与水平滑移均为 0。压痕按高度场着色。没有 GPU 绘制事件或可供 RenderDoc 检查的深度缓冲，未验证最终模型蒙皮、引擎视口或异形岸线。未改用户工程和共享入口。
