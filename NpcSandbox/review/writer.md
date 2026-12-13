# 本机剧作复拍

从 `NpcSandbox` 运行。先照 [本机配置示例](../examples/model.json) 配好模型。脚本使用与工作台相同的 `plan` 或 `prepare`，运行期间请让工作台完成正在生成的请求。脚本遇到同名输出文件会停止，以免覆盖手工修改的作品。

```powershell
node --test tests/writer.test.mjs
node review/writer.mjs --seed 947 --out C:/Temp/writer-run.json --take C:/Temp/dialogue-system.take.json
node review/writer.mjs --scene review/writer-dialogue.json --note review/writer-pickup.txt --take C:/Temp/pickup.take.json
```

省略 `--take` 可以只读台词，不启动 Windows 配音。用 `--scene examples/moon.json` 可以单测一段。额外提供 `--observe 本机照片.jpg` 时会重新看图，使用压缩过的 JPEG、PNG 或 WebP。审片时用现成的画面观察复跑，让两版编剧读到相同信息。

## 三组实际对照

三组输入均指定采样种子 947，原始台词保留在 [旧版输出](writer-before.json)、[9B 自由草稿](writer-free.json) 和 [9B 六格提纲](writer-after.json)。种子只用于复拍，日常使用不锁种子。两次同时改了权重、提示和采样配置，不能把所有差异归给模型大小。

|剧情|旧 2B|9B 六格提纲，未补充设定|
|---|---|---|
|[备用钥匙](writer-dialogue.json)|兄妹各自重复整句，第四拍边走边问，没有约饭|哥哥问起仙人掌，第四拍留白，结尾提到红烧肉。但哥哥突然质疑钥匙数量，没有约好每周哪一天|
|[月桥](../examples/moon.json)|没有具体的暗号，结局缺失|第四拍施法、第五拍格挡准确，但线索晚于出手，最后仍未交代姐姐托人送回信。情节验收未通过|
|[回家](../examples/reference.take.json)|蓝色盾牌把话题引到找符文，只有一人说晚安|商量往亮处走，不再打斗，双方依次道晚安。路线细节仍少|

旧版先跑兄妹。新版六格提纲用 4 线程 CPU，月桥冷启动约 125 秒，回家约 95 秒，兄妹约 80 秒。机器同时有其他任务，时间仅供估计等待。独立尝试把原文中的结尾直接锁进提纲也没有阻止提前揭晓，已放弃该方案。高负载时另一次试验遇到 Node 内置 fetch 等待响应头超时，本机请求现改用 node:http，保留宿主取消信号。已用本机测试服务复核成功、HTTP 失败和取消，未重跑超过五分钟的推理。

## 样片怎样来的

第一次换上 9B [直接分拍](writer-initial.json) 时，哥哥说“行，放我兜里”，到第五拍妹妹才自己提起仙人掌，结尾也没有定下菜名。允许先写自由草稿后，妹妹却把心事说破。于是给同一剧本增添了[一条分拍要求](writer-pickup.txt)，让妹妹只追问哪天来，哥哥自己定菜和日子。模型给出了“就那盆仙人掌？”“它皮厚，死不了。”，走近时无言，末句约在每周五做红烧肉。该轮用 8 线程 CPU，编剧约 92 秒。[实际原稿](writer-pickup.json) 和 [可编辑样片](../examples/dialogue.take.json) 台词一致，没有手改。

后续复核另外两场时发现，自由草稿偶尔写出十二句，真正分拍时会丢掉后半段，回家的结尾也随之消失。工作台已改成先写六格提纲再分拍。上面的补拍命令会用当前版本重新创作，逐字复看请直接打开样片。

## 接入

直接调用 SDK 时可传 `{generate, synthesize, workshop: true}`。生成器会先填写人物目的、暂时保密的内容和结尾要求，再按六拍写排练提示。同一次请求内完成六个镜头的对白。草稿不进配音和作品。省略此选项时沿用只请求六个镜头的接口。

`providers/model.mjs` 根据是否携带图像内容选择服务。顶层模型负责观察，`writer` 负责写戏、续演和改词。两个本地进程复用端口，切换时先等旧进程退出。没有 `writer` 仍可用原来的单模型配置。现有 `NPC_BASE_URL` 接入仍由远端统一处理。只有本机配置了 `reasoning: false` 的服务使用非思考采样参数。根据 [Qwen3.5-9B 的官方说明](https://huggingface.co/Qwen/Qwen3.5-9B#best-practices) 设定温度 0.7、top_p 0.8、top_k 20、min_p 0，并关闭思考输出。

编剧参考 [Generative Agents 的对话实现](https://github.com/joonspk-research/generative_agents/blob/main/reverie/backend_server/persona/cognitive_modules/converse.py) 中的人物关系、当前处境和最近对话。这里一次完成六拍。续演读原设与实际演过的记录，历史最多保留 3000 个字符。局部改写分别读上下两拍，并区分尚未发生的事。重复台词或意外独白会在配音前自动再写一次。不同角色可以互道同一句告别。程序能验证角色、目标和技能编号，情节因果与潜台词仍需看实际产物。
