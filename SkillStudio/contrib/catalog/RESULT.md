# catalog 交接结果

## 可收取的接口与文件

| 文件 | 交付内容 |
|---|---|
| [index.ts](./index.ts) | `createCatalog(nodes?)` 建表，`findNodes(catalog, input, context?)` 查表，附公开的条目、目标和筛选类型。 |
| [example.ts](./example.ts) | 可编辑的同义词与四次查询。可直接运行编译后的 JS。 |
| [catalog.test.ts](./catalog.test.ts) | 独立检索测试，覆盖整段、口语、歧义、反义、空结果、顺序、扩词和筛选。 |
| [sdk.test.ts](./sdk.test.ts) | 当前工程接口的接入测试，逐条验证目录操作与候选生命周期。 |
| [EVIDENCE.md](./EVIDENCE.md) | 一手截图、视频时间、演讲页码、公开实现、二手经验与玩家文案。 |
| [README.md](./README.md) | 接口约定、可编辑示例、构建与运行方式。 |
| [DRAWING-REVIEW.md](./DRAWING-REVIEW.md) · [drawing-review.mjs](./drawing-review.mjs) | 2026-12-13 三个玩家入口实测。包含圈选、开放线、草图、重画与保存重开的实际画面和主入口缺口。 |
| RESULT.md | 本次验证结果与主入口接线位置。 |

共 42 个可检索操作，包括 6 段新表演、26 个细部积木、5 个接招事件和 5 个时间字段。默认结果上限为 6，场景名和角色名均不参与评分。

## 实测

Windows，Node 24.13.0，TypeScript 5.9.3。索引编译时用已有 TypeScript，测试加载器用已有 tsx。只有 SDK 接入测试加载工程已有 SDK 及其依赖。无新增 npm 包。以下命令从 SkillStudio 根目录运行，编译产物为 C 盘下的 index.js、index.d.ts、example.js 和 example.d.ts。

```powershell
$catalogOut = 'C:/Users/26349/Documents/SkillStudioDev/contrib/catalog'
node node_modules/typescript/bin/tsc contrib/catalog/index.ts contrib/catalog/example.ts --target ES2022 --module ES2022 --moduleResolution bundler --strict --skipLibCheck --declaration --outDir $catalogOut
node "$catalogOut/example.js"
node --import tsx --test contrib/catalog/catalog.test.ts contrib/catalog/sdk.test.ts
```

| 检查 | 实测结果 |
|---|---|
| 独立严格编译，运行编译后的样例 | 通过。「让它兜一圈飞回来」得到「飞出去再回来」。「打空才接第二招」得到「落空后接招」。 |
| 检索测试 | 25/25 通过。其中 21 句分别断言首项，其他用例核对空输入、交集、限量、同义词与稳定顺序。 |
| 当前 SDK 接入 | 2/2 通过。逐条检查全部 42 项。6 个新段按顺序组合后回读实际积木值。5 种触发条件逐一通过图校验。秒数栏核对单位及边等待。 |
| 候选、采用与重开 | 在上述 SDK 测试中，把默认直飞改成追踪，先放弃再采用。经 JSON 序列化、工程校验与 Session 重开后，技能 ID、演员列表和新路线均与预期相符。 |
| 资料复核 | 逐页核对 Statescript 节点及等待实现，在原会录像定位 09:59、10:35。Epic 原图中 On Completed 有端口且空接，三条结束线来自淡出、中断和取消。公开移植的 C++ 用固定版本复核。 |
| 失败与修正 | 初版按词长匹配，「没打中以后」含有较长的正向词「打中以后」。现行版排除被紧邻否定词修饰的匹配，并把该句纳入测试。「横扫」在动作和范围两处同名，整段评分现已按不重叠文本计分。最终 27 项测试失败数为 0。 |
| 2026-12-13 玩家措辞同步 | 更新两组创作、追改和验收示例。重新严格编译并运行四次示例查询，「蓄力时间太长了」定位到「多久出手」。击飞与持剑旋转的逐轮预览是宿主验收场景。 |

## 主会话接线位置

- **新段搜索**。在 app/blueprint.tsx 的 Canvas 新段入口旁展示 `kind: 'segment'` 结果。点击卡片或 Tab 聚焦后按 Enter／空格，从 `createBlockSkill` 新建一段，按返回顺序调用 `applyBlock`，全部成功后只调用一次 `Session.propose`。取消候选即可回到原工程。
- **改当前段**。在 app/blocks.tsx 的 BlockDesk 托盘输入框传当前 `slot`。选中结果走现有 `useBlock(key)`。路线的近身光弧和脚下法阵已受 SDK 支持，宿主若只开放托盘已有选项，可用 `allowedIds` 限定。宿主沿用原有锁定和整笔修改校验。
- **接下一段**。app/blueprint.tsx 选中连线时传 `kind: 'trigger'`。点击结果更新该边的 `when`，复用现有 `replace` 流程。搜索时长时 `wait` 定位到边设置，其他字段定位到当前技能详情。结果也可用原生按钮与详细数值输入框完成键盘操作。
- **工程边界**。索引只接收字符串和搜索上下文，不接收采样帧。节点目录 ID 仅用于显示和筛选。工程继续使用现有技能、实体 ID、graph／旧 link 读法和 .skillproject 格式。更改和发布由主会话负责。

## 限制

口语覆盖来自这份可编辑词表。跨句指代、双重否定、多段指令的顺序和数值解析仍需宿主已有的意图处理。本次验证的是词条检索、可编辑宿主映射及公开材料，玩家可理解性和主入口操作仍待整合后试用。接招时还要满足运行时事件、等待和动作占用条件。当前索引没有直接操作视口或打开服务的入口。
