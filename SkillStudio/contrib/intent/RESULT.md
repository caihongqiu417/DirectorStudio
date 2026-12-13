# 独立实测

入口 index.ts 导出异步 plan(input, provider?)、PlanInput、PlanProvider、Candidate。结果包含 project、selectedId、summary、unresolved、revision。选区可为空；revision 为输入快照版本。依赖现有 sdk/author、sdk/document、sdk/graph、Zod 与造型生成器。README.md 包含接线示例与完整复现命令，test.ts 保存指令和预期字段，flower.skillproject 保存实测候选。

40 条人工编写的独立评测指令，逐条重新使用同一双节点基线。单次本机 CPU 批次 58.8 ms，含比对和工程克隆，不含启动 Node。36 条完成预期编辑，4 条明确未支持，漏改 0，误改 0。未支持项为镜头上移十米、下雨条件、脚本生成粒子、引用不存在的第二十段。未支持用例要求整份工程保持原值。误改按目标字段之外的整份工程差异计数。此组由实现方编写，不能据此估计真实玩家成功率。

重点复验通过。第二段清除冻结并使用花瓣几何，第一段整个对象深比较一致。候选写盘后重新解析成功。延迟提供方请求期间向同一个 Session 提交新候选，旧请求随后返回，Session.propose 拒绝旧版本，新候选和已采用工程均正确。另测空工程先后编排、四种条件连接、同条件的两个并发分支，以及提供方拆分相邻词组。TypeScript 严格检查通过。

主入口应在输入提交时采集快照，在 await 之后以返回 revision 提案；如果仅改变选区或重复发送请求且 revision 未变，主入口另以请求序号判断最新输入。规划器使用工程列表序号，若 UI 按图路径编号，接线时需要协调编号语义。当前 time 不生成关键帧。「不要冰」仅清除已有 freeze，原有蓝色仍保留。当前字典支持有限，完整句无法解释时回退。保留颜色对已有 look 整体作保守检查。并发验收检查工程边及触发语义；本线没有启动图形宿主，未测实体运行回放、镜头和录像。

## 2026-12-13 画面候选与真人草图

独立入口监听 49161。浏览器实际接收鼠标笔迹、文件上传、圈选、文字、采用、取消、保存和重开。plan 的返回结构沿用原协议，可选 drawing 输入的类型在 drawing.ts，纯文字仍可走原入口。此次实测使用公共 SDK 的 showRange、spin、propScale、projectSchema、Session、buildSequence 与共享 WASM。公共追改的四项回归以及本线 TypeScript 严格检查通过。

| 实际操作 | 结果 |
|---|---|
| A 地面圈与文字一起生成；只画小圈；再说蓄力太久了 | 半径 4.20 → 2.20 米，原本击飞 2、3 两人，缩圈后仅击飞 2。等待 1.50 → 1.05 秒，整份工程深比较仅 release 变化。最终第 41 帧对手 2 离地 0.550 米，对手 3 高度为 0；把对手移出范围后两人高度均为 0 |
| B 圈角色并说我想这么转；调快；圈剑并重画 | 1.0 → 1.5 圈/秒；第 12 帧把剑从 1.0 倍延到 1.65 倍。只有 propScale 变化，范围保持 2.80 米。取消恢复原画面，采用后重开的握点与剑尖相同。第 10 帧两版全画面逐像素相同。只有笔迹的闭合新轮廓也可预览 |
| 独立纸稿与当前画面 | 上传图可保留原图并圈局部。真人脸与剑排在同一页，圈住剑后「我想这么转」产生持剑旋转候选；在未采用候选上调快并取消，回到原 1.0 圈/秒，再次追改到 1.5 圈/秒。停在第 12 帧，用真人圈的轨迹选中剑，在尖端补两笔，只有 propScale 变为 1.57。真人圈映射到地面得到 2.17 米圆域 |
| 抽查与回放 | 同帧图、正反面原速编码、换位、范围外落空均已保存。A 的 5 段各 103 帧，B 的 4 段各 85 帧。Chrome 以 1×完整解码播放九段，30 fps，报告掉帧 0。复查了第 12 帧剑的前后图、第 41 帧击飞与整段抽帧序列；没有真人连续审片记录。人物以二维投影示意，未验证主工作台的最终蒙皮、声音或 GPU 遮挡 |
| 负例 | 版本或帧已变、选区已换、锁定、圈住多个对象而没有文字区分、看不到剑、尚未开始转剑，均拒绝改动。普通文本空笔迹继续进入文字规划器 |

纸稿的独立留出集含 224 张真人速写。32 张剑自动认出 10 张，其余 22 张保持 unresolved。32 张圈认出 30 张，其余两张保持 unresolved。160 张干扰图中 159 张没有触发工程编辑，一张折线误认。以上为向量输入统计；实际浏览器另测了组合纸页的 PNG 上传。数据包含限时画的单物体，尚无普通玩家自由画完整战斗分镜的成功率。纸稿识别仅用于定位图意与道具类别，SDK 工程保存原创道具及其参数。原图精确刃形、完整人物姿势和箭头间的自由因果关系仍有缺口。直接画到地面的圆按半径拟合；有离地中心、凹角或自由边界的区域需要轮廓文档与多边形运行时。

**组合回归**使用同一份真人 25 点笔迹依次调用 gesture 的 inkCandidate、本线 plan、brush 的 proposeContour，始终从未采用的最新快照传入，并在 readWork 中重新打开合并结果。圈的节点 ID、连线、原轮廓和两次编辑间的选区一致。等待由 1.20 秒缩为 0.85 秒，轮廓 wait 显式同步。brush 的 2.4 rad/s 映射成 SDK 的 0.381972 圈/秒；文字调快得到 0.9 圈/秒，回写轮廓为 5.654867 rad/s。剑形和独立作用半径未变。换算、轮廓同步和整份复合候选都在 cross.test.ts 中验证；完整工作台仍需在一个采用/取消事务内持有 Project 与 ContourDocument。

同一手绘圈在世界位置 (1.95, 0) 测出了差异。笔刷多边形包含这个足点，手势输出的 Project.area 为 1.4 米，加上角色半径 0.4 米仍未触到这个足点。完整工作台应把所画区域的显示和接触都接到同一边界，并用同一个节点 ID 找到轮廓；跨端只存 Project 会丢精确轮廓。工作台还需接入草图笔迹与可见选区、同帧相机和对象局部坐标，并明确由哪一端显示圈/秒、哪一端存 rad/s。未在公共工作台执行两例的整段输入与验收。

最短组合复核从 SkillStudio 根目录运行 `node_modules/.bin/tsx.cmd contrib/intent/cross.test.ts`。生成 cross-output.json 和可重开的 cross.gesture.json。浏览器入口、其他复跑命令与数据出处见 README.md 和 SKETCH-SOURCES.md。C 盘 Documents/SkillStudioDev/contrib/intent 中保留 A-final.skillproject、B-final.skillproject、human-final.skillproject、human-selected.png、human-samples.png、review.json、paper-evaluation.json、playback.json、各机位 MP4 和交叉输出。

新增源码及数据为 drawing.ts、paper.ts、sketch-features.ts、references.json、human-input.json、preview.ts、preview.html、serve.mjs。独立测试与复现工具为 drawing.test.ts、cross.test.ts、paper.test.ts、review.mjs、human-review.mjs、playback-review.mjs、quickdraw.py、prepare-references.ts。依赖沿用现有项目；重取研究样本需 Python 与 Pillow，录制需 FFmpeg。
