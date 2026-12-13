# Score 接线协议 v1

使用 [index.ts](index.ts)。[schema.ts](schema.ts) 导出类型、Zod 严格图结构和端口描述。所有帧从 0 开始，整数，作品 fps 为 24、30 或 60。右手系，Y 向上，米，米/秒。运行帧不会改写图、输入或工程。

```ts
const take = compileScore({
  version: 1, fps: 30, entry: 'a',
  nodes: [
    { id:'a', op:'cue', channel:'action', name:'抬手', frames:12 },
    { id:'b', op:'cue', channel:'vfx', name:'星环', frames:20 }
  ],
  edges: [{ from:'a', port:'done', to:'b' }]
})
if (take.ok) console.log(take.sample(12).active)
```

## 输入与寻帧

- `compileScore(score, options?)` 接受结构化 JSON 数据，返回 `Take`。先验证全图，包括断开的子图。失败返回 `ok:false`、`diagnostics` 与空表。警告 `unused` 允许未接节点。诊断有 severity、code、message，以及适用的 node、edge 数组下标、frame。结构错误的 message 含字段路径。
- `ScoreOptions` 可含 actors、aim、tracks、inputs。actors 的首项为施法者，以稳定正整数 ID 引用。无演员的纯通知图默认施法者为 1。pos 是第 0 帧脚底，默认按 velocity 匀速。tracks 为 `[{id,keys:[{frame,pos}]}]`，线性插值，首尾外保持，覆盖匀速。SDK 变速或位移时用 `options.tracks=captureMotion(sequence,score.fps,lastFrame)` 显式取样，最多 8192 帧。
- `Input` 为 `{frame,kind,name,target?,value?,point?}`。kind 可选 key、message、collision、enter、leave、tick、release、finish、active、miss。value 为数字、布尔或短字符串。输入为录好的事实。实时输入变化时用增补后的记录重新编译。外部事件不会反过来修改 SDK 物理。
- `take.sample(frame)` 给出该帧开始的 events 和持续中的 active，区间为 [frame,until)。瞬时事件只在 events 内。首次前播用 `between(-1,frame)`，以后用 `between(previous,frame)` 获取左开右闭区间。倒拖从 active 重建，不重播声音。end 是根完成和最长事件结束的较大帧号，可能有瞬时事件，播放要包括该帧。
- `ScoreEvent` 含 id、frame、until、node、target、channel、name，按需带 point、kind、value、params、ref、plannedUntil。id 在该次编译内唯一，节点用字符串 id。中断、召回、印记刷新可截短 until，plannedUntil 保留原时长。宿主用后者算归一化进度，避免提前放完。持续节点直接用 active，单次事件按 id 去重。
- 通道 action、trajectory、vfx、audio 交宿主。zone 表示范围，signal 为消息及范围边界通知，mark 表示目标的层数，detonate 为消费确认，interrupt 为打断，recall 为返程。ref 指向原 trajectory 事件 id。名称是数据，图中不含脚本、资源加载或动态函数。

## 节点与出口

所有节点带 id、op、可选 label。边 `{from,port,to}` 从具名出口接到目标的 in。允许多入边和多出边，每次进入独立执行。done 在专用出口的所有子树完成后触发。普通多出边同帧并行，按数组次序入队。通过子图引用共享逻辑，禁止回边。

| op | 主要参数和出口 |
|---|---|
| cue | channel、name、frames、subject?、params?、pins?。0 帧仅通知。trajectory 另有 arrived 和 recalled，分别在自然到期与被召回时触发。 |
| sequence / parallel | step 按边序逐段等待，branch 同帧开始，等所有子树完成。 |
| delay / repeat | 等 frames 帧。重复从第 0 轮起，每 interval 帧触发 each，共 count 次，允许重叠，最后汇合。 |
| subgraph | entry 指向任一节点，子树完成后返回。 |
| wait | kind、name、frames、filter?。在 [启动,启动+frames) 等第一条匹配信号。按 routes 匹配 value，否则走 hit，未等到走 timeout。 |
| interrupt | body 运行期间监听 kind、name、filter?。匹配时取消本次 body 及后代的延迟、等待与存续演出，走 interrupted。自然结束走 complete。之前已发的消息和已写的印记不回滚。 |
| message | 向同一演出广播 name、value?，携带当前目标。 |
| mark / if / detonate | 以 subject 和 name 区分印记。mark 立即累加 add（默认 1，上限 999），刷新 frames 帧有效期，不阻塞。if 按 min（默认 1）走 yes/no，detonate 只在成功时消费该目标的全部同名层。 |
| zone | center 取固定坐标、aim、caster、target 或实体 ID。radius 与 outline 二选一。圆形按 XZ 脚底中心到圆心的距离 ≤ radius 米判定。outline 为相对中心的 XZ 米制轮廓，边界计入。excludeImmune 可排除免疫目标。include 选 all、others（排除施法者）、allies 或 opponents，默认全部。enter、leave 逐帧检查，every 可按范围启动帧对齐 tick。自然结束给余下成员补 leave，打断直接关停。专用出口与同名信号同时可用。事件 point 为启动圆心，params.center 指明跟随对象。 |
| recall | 截止本目标上所有同名存续去程并生成 frames 帧返程。收回后走 found，未找到走 empty。返程路径交宿主。 |

subject 可选 caster、target 或 ID，默认继承当前 target。filter 是等待者的目标筛选。命中、打断和范围的专用出口继承事件目标和位置，返回后回到调用者上下文。同帧先排空定时工作，再按输入顺序广播，内部信号追加在当帧队尾。每条信号送达所有已注册的匹配监听器，处理完本条引发的工作才送下一条。新监听不会重复消费旧按键。

## 自定义端口与上限

`describePorts(node)` 返回输入、输出、类型、标签和单位等。cue 的 pins 是描述 params 的值输入，按声明检查类型、上下界。执行线不能接到参数口。wait 的 routes 可用任意唯一的值和端口名增加真实分支，例如 `[{port:'shine',label:'点亮印记',value:'charged'}]`。见 [样例图](sample/echo.score.json) 的 reply 和 ripple。

最多 2048 节点、4096 边、8192 条输入、64 名演员、128 次重复、86400 帧。调度任务与事件合计不超过 65536，匹配、范围与作用域检查不超过 200 万。超限返回错误并丢弃结果。帧级圆形范围不能代替高速连续碰撞。外部物理碰撞通过 collision 送入。
