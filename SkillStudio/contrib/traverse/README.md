# 定向穿身与返回起点

在蓝图位移节点起动时调用 [planTraversal](index.ts)。输入为 SDK 的 Entity 与 Point，坐标单位为米，右手系、Y 向上。actors[0] 是施法者，各实体有唯一稳定 ID、非负半径和有效脚底坐标。返回值是一份新的世界坐标。

```ts
const anchor = { ...actorsAtStart[0].pos }
const landing = planTraversal(actorsAtStart, aim, 'through', 4)
// 宿主把 landing 交给位移播放器。回程节点起动时再次取演员快照。
const back = planTraversal(actorsAtReturn, aim, 'return', 2.5, anchor)
```

- **through** 从施法者指向 aim 的 XZ 方向筛选对手。两角色半径之和确定走廊半宽；中心在前方或水平同点的对手入选。把落点放在对手脚底沿选定方向再走两角色半径之和的位置。剔除超距或会与第三个角色圆柱重叠的落点。剩余对手按两脚底间的三维距离排序，同距取较小 ID。无方向或无可达对手返回施法者现位置。
- **return** 指向预存 anchor，三维直线距离受 distance 限制。缺少 anchor 或额度为零时返回现位置。返回节点由宿主保存并传入对应施法实例的起点。
- 两种模式都读起动时刻的脚底坐标。宿主负责评估动态演员、动画、地形及墙体。实体免疫属性和技能槽位不参与几何判断。

从 SkillStudio 目录执行独立回归。

```powershell
node --import tsx --test contrib/traverse/traverse.test.ts
node node_modules/typescript/bin/tsc --noEmit --allowImportingTsExtensions --skipLibCheck --target ES2022 --module ESNext --moduleResolution Bundler --strict contrib/traverse/index.ts contrib/traverse/traverse.test.ts
```
