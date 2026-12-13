# 星织技能工坊 · 表现验收矩阵

双击 coverage.html，可离线按文字与证据等级筛选。点击官网页时需要联网。对单个英雄，先看每个带编号的技能栏，再按机制读同一栏的多行。

从 SkillStudio 目录执行：

```powershell
node --import tsx --test contrib/coverage/coverage.test.ts
python contrib/coverage/render.py
```

如需更新公开资料，先执行 `python contrib/coverage/collect.py`，再重新生成报告并复核未知和优先级。采集需要 Python、requests、beautifulsoup4；生成页面只需要 Python 标准库。无需服务进程。

## 数据与接线

matrix.json 是可编辑快照。heroes[].id 与 skills[].slot 在本次快照中定位技能栏，版本变化时栏位可能改变。skills[].cues 保存命中的通用词。rules 记录匹配式、SDK 状态及其依据。index.ts 导出 CoverageMatrix 与 requirements(matrix)，传入 JSON 即可迭代；英雄名仅作资料索引。建议在帮助菜单打开静态报告。当前不写工作台和工程协议。

## 资料和使用范围

名录取腾讯公开 JSON，逐编号读取移动页的英雄名和技能栏，必要时检查桌面页。记录页面的机构署名（缺失为 null）。日期按北京时间。页端不提供对应客户端补丁号。对多形态、技能内嵌被动以及不能独立识别的子招，保留官网实际栏位。中文名称仅用于追踪，未使用游戏美术、影音或整段说明。[腾讯英雄目录](https://pvp.qq.com/web201605/js/herolist.json) · [官方移动技能栏示例](https://pvp.qq.com/web201605/herodetail/m/517.html)

阅读了 ComfyUI execution.py 的输入校验和执行错误按节点定位的设计，用其区分结构证据与运行结果。实际运行复用本仓库 createRuntime、buildSequence 和 sample，独立试题向图传入 edges。仅借鉴公开设计，未引入第三方实现或素材。[ComfyUI 源码](https://github.com/Comfy-Org/ComfyUI/blob/master/execution.py)

## 如何解释数字

按英雄编号去重名录，按编号和页内栏位去重技能，按编号、栏位、标签去重需求。同一技能可计入多类。未知技能数量不能从缺页英雄数推算。词匹配用于发现候选机制，解释完整行为需要读原页。状态评估对象是标签定义的通用能力。仅可组合表示模型已有相关字段但本线未执行该试题；缺能力限定于当前主 SDK 的运行语义。护盾外观与破裂是编辑器的验收需求，官网出现护盾仅提示核对，其破裂演出需另查。
