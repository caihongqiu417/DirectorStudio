# 本地动作服务

服务入口是 [index.ts](index.ts)。用户给出一句动作、时长和可选的手别、种子。返回的单个 GLB 或 BVH 能独立导入，工程只需保存动作附件与剪辑参数。编辑、回拖、重新打开已保存的作品时无需再次推理。

| 来源 | 处理过程 | 输出 |
| --- | --- | --- |
| `auto` | 先查词条，未命中、覆盖英文提示或需要更换用手的特定动作走模型 | GLB 或 BVH |
| `library` | 精确匹配内置骨骼动画，未命中会反馈。保留原片用手，按请求时长缩放时间 | 单片段 GLB |
| `model` | 在本机 CPU 以文本和随机种子运行 SprongMotion-14M | 22 个关节的 BVH |

内置词条包括施法、蓄力、举手施法、横扫、投掷、受击、起跳、腾空、走路、跑步、慢跑、待机。库内同一词条与时长得到相同动作。要再做一版，可以选模型并更换种子。

## 接入浏览器

从同一站点提供 `public/actors` 和 `public/models`。浏览器需要支持 Web Workers、WebAssembly SIMD 和安全上下文中的 Web Crypto。可直接用工作台的 localhost 地址。

```ts
import {generateMotion} from './motion/service'
import {loadMotion} from './motion'

const take = await generateMotion({
  text:'右手挥手', mode:'auto', duration:3, hand:'right', seed:1
})
const {clips:[clip]} = await loadMotion(take.filename, take.data)
const motion = {clip, start:0, end:clip.duration, speed:1}
// 将 motion 交给角色的 sample，也可将下方文件作为工程附件。
const file = new File([take.data], take.filename)
```

时长范围 0.5 到 10 秒。模型默认 2 秒，素材库默认原片长度。种子范围 0 到 2147483647。首次模型请求由 Worker 加载权重和运行时，校验 SHA-256 后开始推理。同一页面复用实例，空闲 60 秒后释放。模型不访问外部服务，无需账户、收费凭据或 GPU。

模型接受英文。[prompt.ts](prompt.ts) 用动作词、方位和手别将常见中文动作映射到短英文句，用户可查看返回的 `prompt`。例如「双手向前推」对应 `a person pushes forward with both hands`。这层只有规则映射，无法完整理解任意中文描述，可输入英文或传入 `english` 覆盖。长句可能只识别部分动作，推荐每次生成一个动作。模型偶尔会选错手、滑步、动作不自然或穿插，尤其是翻滚、复杂组合和接触动作。可更换种子或简化描述后再试。

## 在 Node 运行

项目安装依赖后，从 SkillStudio 目录执行。输出目录应避免与已有同名文件重叠，命令会拒绝覆盖。

```powershell
node --import tsx motion/service/cli.mjs "双手向前推" --duration 2 --seed 7 --out "$env:TEMP/SkillStudioTakes"
node --import tsx motion/service/cli.mjs "腾空" --mode library --out "$env:TEMP/SkillStudioTakes"
node --import tsx --test tests/motion-service.test.ts tests/motion.test.ts
node tests/motion-service.mjs "$env:TEMP/SkillStudioMotion"
node tests/motion-review.mjs "$env:TEMP/SkillStudioMotion" --generated --movie
```

Node 可从 [local.mjs](local.mjs) 调用 `createLocalMotionService()`。前两条命令会写入可直接导入的 BVH 或 GLB，标准输出给出方法、英文提示、来源、种子及耗时。第三条命令检查库内条目、真实 CPU 推理、BVH 转换后的关节位置、导入、换角、脚步和挂点。最后两项需要本机 Chrome，录屏还需 FFmpeg。浏览器测试禁用 GPU，记录冷启动及复用耗时、掌心行程，保存 BVH 与 metrics.json。复拍输出 30 fps 正面和反面全身录像，第 39 帧和第 135 帧分别处于挥手、推掌动作的第 1.3 秒，另附侧面图。

## 更换提供方

```ts
import {createMotionService, type MotionProvider} from './motion/service'

// 由接入方传入返回完整人形 BVH/GLB 的推理函数。
function withProvider(provider:MotionProvider) {
  return createMotionService({provider})
}
```

提供方收到 `{prompt, duration, seed}`，返回 `Promise<{filename, data:ArrayBuffer, duration, source}>`。保留 `source` 以便展示真实来源。可另传 `read(relativePath)` 替换素材库读取。模型失败会保留错误，服务不会用现成片段冒充新生成动作。

## 数据和许可

- 模型为 Seger Endendijk 发布的 [SprongMotion-14M 1.0](https://huggingface.co/SegerEnd/SprongMotion-14M/tree/f1c84bf0819fc408fd27187c3ecfd323e3e9412c)。原始 `SprongMotion-14M-v1.0-Q8_0.gguf` 重命名为 `public/models/sprongmotion.bin`，33,337,824 字节，SHA-256 为 `68fbd311a0d7d75f60508b35254171583c85880e7e124140457b57ac84c5de9d`。权重内容未经修改。使用 Apache-2.0 许可，保留 [模型声明](../../public/models/NOTICE-model)。未打包训练数据、示例视频、角色或模型卡封面。
- 使用 [SprongMotion runtime 1.1.0](https://github.com/SegerEnd/sprongmotion-runtime/releases/tag/v1.1.0) 官方 WebAssembly SIMD 构建。原始包 `sprongmotion-1.1.0-wasm.tar.gz` SHA-256 为 `6180df70df1ab31c28d940707d496a12e7a8ea2f272f6832e768c8b61c8f9e84`，其中未经修改的 `sprongmotion.wasm` SHA-256 为 `27f94f3ea9779a73fa2fd72fd028a49d6064cafb20ccf1266af9bf3195179676`。作者 Seger Endendijk，附 [原始声明](../../public/models/NOTICE-runtime) 和 [Apache-2.0 许可](../../public/models/LICENSE)。[Worker](../../public/models/sprongmotion.js) 改编自上游 [05_wasm.mjs](https://github.com/SegerEnd/sprongmotion-runtime/blob/v1.1.0/examples/05_wasm.mjs)，增加资源完整性检查、错误处理及 Worker 复用。
- 模型输出的原始 BVH 为 20 fps、厘米、Y 向上。转换器给锁骨和双臂换到 T 姿势参考系，将颈部偏移改为向上，用父骨参考旋转的逆矩阵及当前骨参考旋转重写各帧局部旋转。关节世界轨迹保持不变，按请求秒数将首末采样点对齐时间窗，因此成品 BVH 的采样间隔可能略有变化。模型骨架没有独立手指。重定向按角色腿长换算根位移。大头角色以头部包围体对手掌和腕做避让，宽帽檐、服装以及手指的精确碰撞尚未处理。
- 库内片段来自 [KayKit 与 Quaternius 的 CC0 角色包](../../public/actors/README.md)。检索时仅打包选中片段的时间、旋转、位移、缩放采样和骨架层级，不附带角色网格及纹理。
