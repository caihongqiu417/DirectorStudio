# 星织技能积木搜索

从空白工程开始搜到的是可见的一段表演。选中路线后输入「光弹能拐弯追人吗」，会找到「追着目标飞」。选中连线后输入「没打中以后就接第二段」，会找到「落空后接招」。每个结果都有稳定的目录编号、中文短名、一句详情和可交给宿主的操作描述。

## 玩家怎么描述这招

新建时的输入提示用「你想做一招什么样的技能？」。看过预览，提示换成「刚才这招，你想改哪一点？」。示例和验收沿用玩家对画面的说法。「轻盈流动」「沉稳蓄势」供制作和审片时比较表演。

以下两组原话来自玩家。每次追改都从当前这招的上一轮预览继续。

| 玩家怎么说 | 怎么看这次预览 |
|---|---|
| 「我想要一个重击蓄力的技能，蓄力的时候显示技能范围，蓄力完击飞一点范围内其他英雄。」 | 「我在等它出手时就能看见范围，蓄完力，圈里的人才被打起来一点。」 |
| 「这个击飞太多了」 | 看刚才指的是谁、选中了哪一处。有足够线索就按所指改低高度或减少人数。两种解释都成立时才问「你想让他们飞低一点，还是少打飞几个人？」 |
| 「蓄力时间太长了」 | 「这回早点出手了。蓄力时还能看见那个圈，打飞的样子跟刚调整的一样。」目录用这句话可以找到「多久出手」。 |
| 「我想要一个类似亚瑟的转圈圈的技能」 | 「我想看到角色拿着剑转圈。」英雄名用来说明机制，预览使用原创角色、动作和视觉。 |
| 「想要速度更快」 | 沿用刚才持剑转圈的预览。「同样这段时间里，他多转了几圈。」 |
| 「转圈时候剑更大点」 | 「刚才的转速正好。现在转起来剑更大，停下来又是原来的大小。」同机位对照两版，核对这一轮只改旋转阶段可见的剑，作用范围、转速和出收招时刻都沿用上一版。 |

这些是宿主的追改验收场景。目录可定位蓄力时长。击飞高度、受影响人数、角色转速和分阶段剑尺寸不在当前目录中，需由宿主依据所选对象和阶段处理。直接把这些追改映射到飞行速度、释放枚数或技能主体大小，会改到别的东西。

同样的两段创作已用实际圈选、手绘和草图导入复核。报告按页面记录哪一步有可编辑的画面结果、当前主入口在哪一步中断。[玩家画面入口实测](./DRAWING-REVIEW.md)

## 使用

```ts
import {createCatalog, findNodes} from './contrib/catalog/index.js'

const catalog = createCatalog()
const starters = findNodes(catalog, '')
const routes = findNodes(catalog, '光弹能拐弯追人吗', {slot: 'path'})
const next = findNodes(catalog, '没打中以后就接第二段', {kind: 'trigger'})
const period = findNodes(catalog, '命中后等一下再接', {kind: 'timing'})
```

| 接口 | 行为 |
|---|---|
| `createCatalog(nodes?)` | 一次建立索引。默认 42 项。传入自定义条目时以该列表建库，复制元数据，检查唯一 ID 和显示名。可编辑词表见 example.ts。 |
| `findNodes(catalog, input, context?)` | 返回按相关性排序的 `CatalogNode[]`。默认最多 6 项。空查询默认展示 6 段表演，限定范围时浏览这一范围，有文字且无匹配时返回空数组。 |
| `context.kind` | 限定整段表演 segment、细部积木 block、边条件 trigger 或时间字段 timing。 |
| `context.slot` | 只搜对应的细部积木。与 kind、allowedIds 同时使用时取交集。 |
| `context.allowedIds` | 由宿主根据当前入口或可用能力传入允许的目录编号。空数组得到零项。 |
| `context.limit` | 筛选和排序后取前若干项。小于 1 或非有限值得到零项。 |

显示卡片用 `label` 和 `detail`。目录编号标识一个可选操作。作品中的技能编号由宿主创建，两者各有生命周期。首屏的整段配方从 `createBlockSkill` 新建的单发默认段开始拼装。以下是主会话可直接复用的宿主调用顺序。

```ts
const t = selected.target
if (t.kind === 'segment') {
  const base = session.current
  const skill = createBlockSkill(selected.label)
  let candidate = {...base, skills: [...base.skills, skill]}
  for (const b of t.blocks) {
    candidate = applyBlock(candidate, skill.id, b.slot, b.key)
  }
  session.propose(candidate)
}
```

替换细部积木时，调用 `applyBlock(session.current, skillId, t.slot, t.key)` 后提议候选。改连线时用 `graphOf` 读取现有边，只改选中边的 `when` 或 `wait`，再用 `reviseGraph` 校验并交给 `Session.propose`。时间字段的数值从现有详细控件取得。搜到「持续两秒」只定位时长控件，实际改值由玩家或既有意图模块决定。

输入做 Unicode NFKC、大小写和空白规范化。完整短名或同义词优先，句中较长的匹配优先。同一表演命中多个积木时，取不同位置的匹配词合计，避免用一个「横扫」同时计入动作与范围。相同分值保留词表顺序。紧贴词前的「没」「别」「不要」等会抑制正向匹配。词表可以按实际玩家用语补充。

## 复现

在已有依赖的 `SkillStudio` 根目录执行。索引运行时只用标准 JavaScript，整个流程使用 CPU。

```powershell
$catalogOut = 'C:/Users/26349/Documents/SkillStudioDev/contrib/catalog'
node node_modules/typescript/bin/tsc contrib/catalog/index.ts contrib/catalog/example.ts --target ES2022 --module ES2022 --moduleResolution bundler --strict --skipLibCheck --declaration --outDir $catalogOut
node "$catalogOut/example.js"
node --import tsx --test contrib/catalog/catalog.test.ts contrib/catalog/sdk.test.ts
```

编译后的示例打印四组结果，可改 [example.ts](./example.ts) 中的句子或别名再运行。证据页含直接可定位的编辑器原图、原会录像和源码。接入位置、验证结果与限制见报告。[中文版证据清单](./EVIDENCE.md) · [实测与交接](./RESULT.md)
