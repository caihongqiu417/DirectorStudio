# 星织 · 独立特效 SDK

从 SkillStudio 根目录运行。有 Node.js 22.16+ 和工作台原有依赖即可。

```powershell
node --import tsx --test contrib/effectkit/*.test.ts
node node_modules/typescript/bin/tsc -p contrib/effectkit
```

```ts
import {emptyFx,reviseFx,compileFx,sampleFx} from './contrib/effectkit/index.js'

const blank=emptyFx(30,729)
const first=reviseFx(blank,'掌心三道青色光弧环绕，掌心十二颗金色光点散开')
const preview=reviseFx(first.document,'改成紫色，保留节奏',['l2'])
// 采用时才替换副本。放弃时继续使用 first.document。
const saved=JSON.stringify(preview.document)
const program=compileFx(JSON.parse(saved))
const frame=sampleFx(program,12,{hand:{pos:{x:1,y:1.2,z:0},yaw:.5}})
console.log(frame.commands,frame.stats)
```

`index.ts` 是纯 TS 边界，使用工作台已有 Zod 4 校验。运行时只交付世界空间折线、全宽、棱体轴、材质及混合意图。没有相机或渲染器引用。只保存 FxDocument，编译结果是冻结快照。工程的严格 schema 保持原样，完整图层另存。

## 当场试用

运行 `node contrib/effectkit/server.mjs`，仅监听本机。服务在内存打包。两个页面共用端口。

- [分层试片](http://127.0.0.1:49334/) 从空工程输入上例，或点轻盈、蓄势示例。点画面或图层，输入「改成粉色，保留节奏」，点预览、对比、放弃或采用。「单看」隔离选中层。「全选区」清除单选。右侧可复用、改色、换锚点、编辑完整 JSON。方向键逐帧，空格播放，也有点击按钮、半速、循环、反面、换位、移出范围。
- [圈画试片](http://127.0.0.1:49334/draw) 有独立三人场地。A 在下面写「蓄力的时候就亮这块，蓄完让里面的人飞一点」，直接在两名右侧演员脚下画一圈。保持候选，围绕中间演员重画小圈，再输入「蓄力太久了」点预览文字。拖到第 41 帧。只有中间演员离地。完整操作见 [A 整套](examples/A.ink.json)。
- B 清空，写「我想这么转」，在左边演员身旁画圈。输入「转快一点」点预览文字并采用。在第 25 帧用「圈选轮廓」套住金色光片。输入「这把再大点」再画更长轮廓。也可以不写文字直接画线。对比、放弃、重试、采用、保存、打开。也可从空白导入浅底、横放的单个深色剪影 PNG/JPEG。图片在浏览器本地解析，按列取外边缘。没有尺度的图只替换形状。[B 整套](examples/B.ink.json) 保留原始笔迹、轨道和归一化轮廓。

分层页打开 `.fxscene.json` 可完整重开两人试片，`.fx.json` 只带特效。圈画页打开 `.ink.json`。各页导出的 `.skillproject` 遵守现有工程协议，主工程可读自身字段。独立图层、轮廓曲线和轨道方向另存于整套文件，避免写入未知属性。两个独立页面均不改玩家工作台入口。

## 接口与单位

| 接口 | 约定 |
|---|---|
| `emptyFx(fps=30,seed=729)` | 返回 `skillstudio/fx@1`。右手系，+Y 向上，米。时间取作品帧，秒乘 fps 可给小数帧 |
| `reviseFx(d,text,selection?,planner?)` | 返回 `{document,changed,plan,unresolved}`。源文档不变。selection 是图层 ID 数组，未传才允许新增。空数组禁止写入 |
| `applyFxPlan(d,plan,selection?)` | 严格校验 `add/edit/reuse/keep`，按 ID 应用，越界或非法操作整体失败。keep 在同批内优先。复用后只调色、改锚点仍共享发射器，改曲线时自动拆分 |
| `fxTool()`、`reviseFxAsync(d,text,selection,planner)` | 工具名、说明、JSON Schema 和异步模型入口。planner 接收文档副本、文字和选区，返回操作数据。用请求前的 revision 交给 Session，过期结果由宿主拒绝 |
| `compileFx(d)` | Zod 校验、复制、按优先级排程并冻结。仅在文档变动时重编译。durationFrames 是各层本地帧跨度上界，动态事件开始帧要另计 |
| `sampleFx(program,frame,anchors?)` | 无历史状态。返回 `{frame,commands,stats}`。图层排序用 order 从小到大。ID 由层、锚点实例、粒子序号组成，外层用 skillId 和 cast index 隔离 |
| `castAnchors(input)` | 接现有 createRuntime(bytes) 和 sample 的结果。首位演员是施法者，目标按 ID。位置、左右掌心、yaw、aim、release、interval、fps 由宿主提供。适配器不保存运行帧 |
| `measureFxLoop/fitFxOutline/reviseFxStroke` | 对宿主反投影后的米制点拟合圆与物件轮廓。请求中传入当前帧、fps、skill、ink、selectedId、文本、笔迹和当帧选取用的 sampled 点。返回局部 patch、ink 与选中层。以 ink.node 与 skill.id 防止错改 |
| `inkFx(skill,ink,fps)`、`inkAnchors(ink,caster,skill)` | 生成独立的 disc、ring、trace 指令源，位置用 skill.zone 或当前脚底。范围仅取 skill.area，读秒仅取 release，旋转每秒圈数用 spin，局部长度用 propScale。物件局部轴默认长度 1 米，离地 1.12 米 |

`FxLayer` 记录发射器引用、锚点、开始帧、局部偏移、跟随方式、显示、优先级、绘制顺序及材质。每个锚点可传一项或多项 `{id,pos,yaw,startFrame,trail,at}`。多项须有唯一稳定 ID。yaw 绕 Y 轴，弧度，正向把 +Z 转到 +X。只有 world 缺省为原点。其他未绑定锚点会跳过并列入 stats.missing。follow 用当帧变换，birth 对移动锚点需要只读的历史查询 at(出生帧)，缺省表示所传变换固定。trail 跟从宿主提供的世界轨迹。contact 指正 ID 主接触，secondary 指次级接触，miss 只表示实际返回的非角色事件。无事件的落空不会凭空生成命中。免疫标志与后续玩法交给宿主。

`FxEmitter` 的 count 是发射数量，life、stagger、关键时间为帧，寿命区间左闭右开。radius、height、width 为米，angle、tilt、sweep 为弧度。angle 正向在 XZ 平面从 +X 指向 +Z。关键点从 0 开始，ease 控制到下一点的线性、平滑或保持。alpha、spread 为 0 到 1。颜色是 sRGB 十六进制，emission 为倍率，surface 表达丝光、晶面或发光，混合有 alpha 与 add，缺省深度测试且不写深度。strip 给出世界中心线和全宽，facet 给出轴与横向宽，disc 是依序闭合边界。宿主选择挤出、批处理、材质与视角。预算限制指令数与点数，超限按 priority 优先取舍，不重排随机数。stats.dropped 记预算略过数，访问量保护触发时 truncated 为真。

## 接线

```ts
import {compileFx,sampleFx,castAnchors} from './contrib/effectkit/index.js'
const program=compileFx(document)
const frame=runtime.sample(skill,actors,time,origin,aim)
const anchors=castAnchors({frame,actors,hand,left,right,aim,yaw,fps,
  release:skill.release,interval:skill.interval})
const {commands,stats}=sampleFx(program,time*fps,anchors)
```

在 View.draw 单招与每个联动层使用局部 time。将 commands 交给宿主的绘制适配器，避免同一图层重复显示。圈画接入时，按当前相机将范围笔迹投到 y=0，物件轮廓投到物件高度。可直接沿用工作台已有 drawChange 的 zone、area 和 spin。若使用本线 reviseFxStroke，调用 `session.propose(modify(session.current,skill.id,result.patch),revision)`。整套文件的 sidecar 在采用时一起替换，取消时一起回退。示例 draw.ts 也将笔迹以归一化坐标写到 Project.ink。同一 skillId 与 part 重画只替换自身记录。跨多节点的选择和映射交给宿主。

本地规划器支持中文短句。用逗号区分图层，写明「掌心三道光弧」「飞行六片晶片」「命中光点散开」「第二层推迟三帧」「保留光环颜色」「不要拖尾」。持续时间可用秒或帧，文字角度用度，旋转用圈。按对象、属性、动作与单位组合，未实现通用语义推理。读不懂的整句返回 unresolved，能部分解析的子句可能遗漏修饰语。圈画交互与文本工具不请求网络或公共模型。
