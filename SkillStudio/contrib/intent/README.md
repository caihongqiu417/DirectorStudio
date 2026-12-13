# 中文候选规划器

## 玩家怎么说，下一轮就怎么改

玩家侧的示例、输入提示和验收用玩家自己的话。输入框可以问「你想做什么技能？」。看过预览后可以问「刚才哪一点想改？」。「轻盈流动」「沉稳蓄势」供制作和审片人员讨论，玩家可以直接从想做的事说起。

以下两组用户原话作为后续连续编辑的验收输入。每次追改都以玩家刚看到的预览为起点，结合当前选区和上一轮改动定位对象及阶段。已有的 40 条规划器测试单独记录在 RESULT.md。

1. 「我想要一个重击蓄力的技能，蓄力的时候显示技能范围，蓄力完击飞一点范围内其他英雄。」预览后说「这个击飞太多了」，指的是刚才重击结束时看到的击飞。先看上一轮预览和选区能否定位到击飞高度或受影响人数。两种解释都成立时，问一句「你是想让他们飞低一点，还是让更少的人被击飞？」接着说「蓄力时间太长了」，就从刚改好的预览缩短出手前的等待，保留蓄力时显示的范围和上一轮确认的击飞效果。
2. 「我想要一个类似亚瑟的转圈圈的技能。」角色名帮助理解持剑旋转的机制，角色、动作和视觉采用原创设计。预览后说「想要速度更快」，在这组连续输入里指旋转更快。再说「转圈时候剑更大点」，只改旋转阶段画面中那把剑的可见尺寸。验收时对照上一轮预览的旋转速度、作用范围、出手和结束时刻，并检查转圈以外的剑仍是原尺寸。

从工作台提交输入时记录 session.revision。返回值经过工程 schema 校验，用户采用前可取消。当前不需要模型服务。

```ts
import {plan, type PlanInput} from './contrib/intent/index.js'

const input:PlanInput = {project:session.current, activeId, selectedIds, text, time, revision:session.revision}
const candidate = await plan(input)
if (!candidate.unresolved.length && candidate.revision === session.revision) {
  session.propose(candidate.project, candidate.revision)
  // 在 propose 成功后再切换界面选区
  select(candidate.selectedId)
}
```

selectedIds 优先于 activeId。复选时将同一编辑应用到每个节点。「它」沿用当前作用域，「第 N 段」按工程技能列表的显示顺序定位。「新增一段星环」创建独立节点。「先腾空，然后星环」从空工程创建两段。「命中后同时放出星环和灵珠」从选区接出两条命中时刻启动的被动分支。出手、落空和状态生效可作共同触发点。作品时间 time 单位为秒，供可选分句提供方参考。

可选 PlanProvider 接收独立的输入快照，返回按原文顺序排列的字符串片段。只有相邻且完整的已知词组可由提供方拆分。其输出通过原文覆盖和字段语法两层检查。模型请求失败、字段超限、锁定、互相冲突的保留条件和未知子句都放入 unresolved，整个候选回退。只有受信的主机负责实现提供方。

参考 Roblox Studio 将选择对象带入提示上下文、在执行前审阅规划的做法。[Roblox Assistant](https://create.roblox.com/docs/assistant/guide)

阅读 TypeChat 官方仓库中类型描述意图、校验模型输出、生成可确认摘要的实现说明。本模块沿用这些设计，运行时直接调用项目已有的 literals、modify 和 projectSchema。stepsOf 面向旧 link 链，图模式以 graph.edges 为准，首次建立图时迁移现有 link。[TypeChat](https://github.com/microsoft/TypeChat)

从 SkillStudio 根目录复现：

```powershell
node_modules/.bin/tsx.cmd contrib/intent/test.ts
node_modules/.bin/tsc.cmd --noEmit --target es2022 --lib es2023,dom --module esnext --moduleResolution bundler --strict --skipLibCheck contrib/intent/index.ts contrib/intent/test.ts
```

flower.skillproject 由重点编辑用例生成，可直接在工作台打开。素材引用 SDK 默认角色，未引入外部资源。

## 画在场景上，或从纸上的草图开始

从 SkillStudio 根目录运行以下命令，然后打开 [独立画面追改](http://127.0.0.1:49161/)。

```powershell
node contrib/intent/serve.mjs
```

- 围着施法者在地面画出范围，输入「蓄力的时候就亮这块，蓄完让里面的人飞一点」，点预览。把圈画小，只点预览。接着说「蓄力太久了」。每一轮都可接着改，取消回到这一轮之前看到的画面。
- 在人物旁画圈说「我想这么转」，也可以上传有剑的纸上草图。上传后原图在下方，画面里有多件东西时可以圈出这次要用的部分。点预览，接着说「想要速度更快」。停在旋转帧，用一笔圈住剑，在剑尖附近用一笔或几笔画长，再说「这把再大点」。播放器用圈/秒显示转速。采用后保存的 .skillproject 可重开。
- 纸上的剑没有动线也没有文字时，只预览手里拿的剑。独立纸稿没有尺度，预览会说明默认范围。用当前视口当底图画地面区域时，可勾选「草图按视口尺寸画在地面上」。无法判断的图保持原工程，允许圈局部或用一句话说明。

公共宿主可以向 plan(input) 增加可选的 drawing。FrameInk 包含落笔时的 revision、frame、activeId、selectedIds、地面中心、屏幕笔迹、世界地面坐标和这帧可见剑的节点、角色、握点、尖端、段起始时刻、尺寸。未标尺纸稿通过 paper 传入选区内的线条采样点。time 是工程秒数。当地面点用 XY 表达时，第二维映射世界 Z 轴。宿主在落笔时固定相机，在换帧、换机位、换节点或接受候选时清掉旧笔迹。已有未采用候选通过 session.current 传入。投影拾取与图像裁剪均在本机完成。独立页为遮挡后的剑生成同帧拾取掩码；正式视口应使用其实际可见网格。

从另一终端运行验收。手势和笔刷的交叉复核只需要第一条命令。它读取随源码附带的真人笔迹，输出 cross-output.json 和可重开的 cross.gesture.json。来源、许可和样本划分见 [SKETCH-SOURCES.md](SKETCH-SOURCES.md)。

```powershell
node_modules/.bin/tsx.cmd contrib/intent/cross.test.ts
node_modules/.bin/tsx.cmd contrib/intent/drawing.test.ts
node contrib/intent/human-review.mjs
node contrib/intent/review.mjs --film
node contrib/intent/playback-review.mjs
```

重算纸稿匹配结果时运行以下命令。第一条需要 Python、Pillow 和网络。预览本身离线运行，使用仓库内已有的参考形状。输出工程、图像和 MP4 均在用户 Documents 下的 SkillStudioDev/contrib/intent。

```powershell
python contrib/intent/quickdraw.py
node_modules/.bin/tsx.cmd contrib/intent/paper.test.ts
```
