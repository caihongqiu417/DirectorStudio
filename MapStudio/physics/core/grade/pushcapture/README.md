# 强推与避让的工作台试拍凭证

读取一组已有的工作台试拍记录。原稿沿世界 X 正向平移了 **0.08 米，即 80 毫米**。工作台测试曾执行确认、另存、撤销、重做、重开和重复试算。这里只证明试拍流程记录一致，不代表导演本人批准采用这一版。未确认的推箱节奏候选没有参与导出。

在 `MapStudio/physics` 下调用，`home` 指本机审片资料的 `core` 目录。

```js
import {loadGuardPair} from './core/grade/pushcapture/index.mjs'
const {before,after,proof} = await loadGuardPair(home)
console.log(before.file, after.file, proof.offset, proof.files)
```

每版返回 `file`、`digest`、`take`。路径相对于 `home`，摘要为文件原始字节的 SHA-256。只有固定测试记录齐备且一致时才返回。来源与凭证如下表。

| 记录 | 相对路径 | SHA-256 前 12 位 |
| --- | --- | --- |
| 原始强推 | `grade/portguard/run-89PjCr/original.take.json` | 79da7ebeefcb |
| 工作台未改版 | `grade/guard-ui28/unchanged.take.json` | 79da7ebeefcb |
| 工作台试拍确认版 | `grade/guard-ui28/approved.take.json` | 05fee3c45ea7 |
| SDK 对照 | `grade/portguard/run-89PjCr/confirmed.take.json` | 21aa6ab492f2 |

`proof.files` 给出完整摘要。校验中止、未改和撤销与原版相同，重做、重开和重复试算与工作台确认副本相同。另按现有 `guardui/compare.mjs` 核验工作台副本与 SDK 对照。仅允许派生诊断数值存在小于 10⁻⁹ 的跨运行时差异。两份文件的摘要不同，导出使用工作台副本。演员和物件编号、物理系统、原始身位及手排事件也要复核。逐帧骨盆水平位移与凭证相符，随坡度产生的高度变化最大约 7.34 毫米。

## 复测

设置 `PUSH_CAPTURE_HOME` 指向上述 `core` 目录。前两项测试仅用临时目录模拟不完整记录，设置此变量后还会运行真实文件测试。

```powershell
node --test --test-concurrency=1 core/grade/pushcapture/pushcapture.test.mjs
node core/project/terrain/prepare.mjs "$env:PUSH_CAPTURE_HOME" --guard
# 将 GUARD_BUILD 设为 prepare 输出的新 build-* 目录。已有导出时可直接回读。
node core/grade/pushcapture/verify.mjs "$env:PUSH_CAPTURE_HOME" "$env:GUARD_BUILD"
```

复用 `terrain/prepare.mjs` 与 `scene.exportScene` 生成两份真实导演包、动作计划及布水缓存。核验脚本只读，输出 JSON。通过 `readPack` 检查包清单、模型附件、相同固定镜头、道具轨道、跟随地形的演员路径和计划中的全段关节位置，同时核对表面缓存摘要、尺寸与有限数值。

实测两版均为每秒 24 帧、124 帧、19 个关节，每版核对 7068 个位置分量、14 个道具和 7 片表面，缓存各 7,291,200 字节。箱子水平净移从 607.39 毫米变成 35.83 毫米，触箱由 17 帧缩为 2 帧。两版继承同一个原始标题，识别时请使用文件摘要。这里没有启动 Player，未验证最终渲染或蒙皮。
