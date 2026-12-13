# 角色入口口语解析

[index.ts](index.ts) 导出同步纯函数 `parseSlots(text: string): SlotIntent | undefined`。无运行依赖，入口类别为 `basic | skill | ultimate`。供主入口在普通创作前调用。

- 「普攻用普攻，技能用上挑击飞，大招用重击接横扫」返回 `set.items`，每项为 `{role,text}`。按原顺序把 text 交给生成器，取新子图的入口 ID 调用 bindSlot。「把大招换成穿身再回到原地」只返回大招和完整的「穿身再回到原地」。换绑时宿主传旧槽位 ID。
- 「先普攻，再技能，然后接大招」「普攻技能普攻大招」「大招接普攻」返回 `combo.roles`，保留顺序和重复项。宿主用当前预览中的绑定解析 ID 后调用 composeSlots。多项同类时需要宿主按选区消歧。无绑定的旧工程可回到原有动作编辑流程。
- 单独的「普攻」、局部改色、包含具体动作的「普攻接重击」及不完整的连招等返回 `undefined`。入口无职业、动作或键位映射。装配文本与入口顺序分轮提交。多项装配用标点、换行或空格隔开，未标注边界的连续动作词保留给生成器。

## 复核

从 SkillStudio 根目录执行。87 项通过，其中 18 条装配、11 条连招、57 条交回原入口和 1 项 SDK 联测。严格类型检查通过。

```powershell
node --import tsx --test contrib/slotintent/test.ts contrib/slotintent/sdk.test.ts
node_modules/.bin/tsc.cmd --noEmit --target es2022 --module esnext --moduleResolution bundler --strict --skipLibCheck contrib/slotintent/index.ts contrib/slotintent/test.ts contrib/slotintent/sdk.test.ts
```

[SDK 联测](sdk.test.ts) 从空工程调用 fighterEdit、bindSlot 和 Session.propose。三项装配共 5 个节点，连续换绑后共 7 个节点，旧大招的槽位 ID 保留。组合追加 6 个独立节点，含两次普攻及击飞分支。取消、采用、JSON 重开和撤销通过。本轮验收覆盖解析和 SDK 工程，主工作台输入分流及视口回放由主线接线后验证。
