# 实测交接 · 2026-12-12

逐编号检查中国大陆官网名录 140 项，131 项取得名称匹配的技能页，共 532 个技能栏。名录保留了分职业条目。9 项缺少匹配资料，211 个已知技能栏在本版规则下没有标签。官网移动页补齐了桌面页未收录的英雄，并排除了编号相同而名称过时的桌面页。[腾讯名录](https://pvp.qq.com/web201605/js/herolist.json) · [苍的移动页](https://pvp.qq.com/web201605/herodetail/m/177.html)

685 行中，153 行引用通过的通用运行试题，32 行仅有可组合字段，280 行对应当前主 SDK 的能力缺口，220 行未知。多标签会重复计入同一技能；这些数字不能推导完整技能通过率。按词提取会遗漏同义表达，也可能匹配被动免疫或解除。未逐条人工确认全部语义，玩家从输入到成片的耗时尚未测量。

## 优先开发的五类能力

|顺序|能力|去重技能栏|开发理由与可观察结果|
|---|---|---:|---|
|1|强制位移|108|明确受影响演员、轨迹和结束位置，使击退与击飞可复核。|
|2|施法位移|68|位移后挂点影响下一次出手，适合先打通动作和路线节点。|
|3|护盾外观与破裂|42|需要随演员移动并感知接触的可见外壳。|
|4|再次施放|15|玩家输入时间决定第二段，现有五种自动边不能表达。|
|5|派生实体|11|与视野显隐、弹跳并列；优先选此项，因为实体生命周期也能服务后续场景道具。|

challenges.json 给出五道原创中文试题和观察判据，均待实现。已执行的原创试题放在 coverage.test.ts 中，核验圈内减速、圈外正常速度、状态到期恢复，以及命中与落空图边的分流。此试题核验运行事件和速度；外观颜色未作像素验收。

## 复现与结果

从 SkillStudio 目录执行：

```powershell
python contrib/coverage/render.py
node --import tsx --test contrib/coverage/coverage.test.ts tests/runtime.test.ts tests/graph.test.ts tests/area.test.ts
node contrib/coverage/preview.test.mjs
```

SDK 独立试题和追踪键测试 2 项通过，共用 SDK 回归 24 项通过。Edge 离线打开页面，验证全部行、状态筛选、两条件交集和零结果。运行内核 public/runtime.wasm SHA256 为 90EA2D712FC64F6645928D18632A37FF5D2A747F2951DADCFF6E9E88124ADEE7。未取到技能栏的名录项为心魔六耳、卢雅那、刀锋宝贝、绯泪、星葵、卡芬妮、索文、莉莉安、皮皮；保留各次请求结果。当前快照只反映上述官网端点。

## 文件与接口

- coverage.html 为独立离线入口，可直接从帮助菜单链接。index.ts 导出 CoverageMatrix 和 requirements(matrix)，主入口可按需读取静态 JSON。
- matrix.json 是可编辑数据，stats.json 是可重算统计，challenges.json 是待开发试题。
- collect.py 联网更新官方资料，render.py 离线生成页面和统计。
- coverage.test.ts 依赖现有 Node、tsx 与 SDK/WASM，preview.test.mjs 使用现有 playwright-core 与本机 Edge。
- README.md 记录资料、依赖和更新方式，RESULT.md 记录此次核验。未修改公共文件。
