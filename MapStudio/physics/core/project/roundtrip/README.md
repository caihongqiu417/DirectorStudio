# 原生副本重开回归

在 `MapStudio/physics` 下以单个 Node 进程运行。第一个参数是本机证据的 `core/project` 目录，第二个是独立报告目录。复用工作台已有的依赖与 Rapier CPU 求解器。无需引擎、服务或远程资源。

```powershell
$project = '替换为本机证据的 core/project 目录'
$out = Join-Path $project 'roundtrip'
New-Item -ItemType Directory -Force -Path $out | Out-Null
$env:TEMP = $env:TMP = $env:MAP_DIST = $out
node --single-threaded core/project/roundtrip/check.mjs $project $out
node --single-threaded core/project/roundtrip/legacy.mjs $project $out
```

脚本读取两组真实工程，编号 0 为罗盘，1 为青釉杯。原档从试拍工程内的原始附件解码。对照输入如下。

| 相对路径 | 用处 |
| --- | --- |
| `intervals-DWUOFM/{i}.original.take.json` | 保留旧轨复核记录，未添加外形档复核记录的原始镜头库 |
| `review09/{i}-avoid.directorpack` | 旧版盒形碰撞副本 |
| `landing/trial-yMRLLp/{i}-box.directorpack` | 独立导出的盒形对照 |
| `landing/trial-yMRLLp/{i}-exact480.directorpack` | 按外形凸包、每秒 480 个求解步导出的副本 |

主检查每次新建 `test-*/report.json`，记录输入摘要、首次冲量、最低点、每项通过情况与拒绝原因。`legacy.mjs` 另建 `legacy-*/report.json`，以旧盒形档直接调用保存入口，要求末帧提高 1 毫米、跨作品缓存、同作品同帧不同试拍都被拒绝。如果意外导出，记录副本摘要并尝试重开。两种检查出现异常退出或 `failed` 非零都应视作测试失败。输入文件只读，所有调包、改键和编辑历史只在内存中产生。

## 本机复跑记录

2026-12-14 使用 Node 24.13.0，证据目录均相对于 `core/project/roundtrip`。修复前，`legacy-aN5Wmd/report.json` 记录了旧档 6 次错误放行。修复后，`test-PjNLQ6/report.json` 通过 72 项，其中 54 项按预期拒绝。`legacy-F0XaDj/report.json` 通过 6 项，均在保存前阻止。合计 78 项全部通过。

## 复用入口

```js
import R from '@dimforge/rapier3d-compat'
import {strictOpen, verifyExport} from './probe.mjs'
await R.init()
const opened = await strictOpen(R, bytes, templates)
console.log(opened.trace)
await verifyExport(opened, expectedCanonicalBytes)
```

`strictOpen` 按工作台顺序调用 `fromPackage`、`renderStage`、`validate`。当前版本的验证失败后，只有返回了 `alternate` 才换档重算一次。传 `{retry:false}` 可禁止回退，传 `{landing:true}` 直接尝试外形档。文件名仅用于显示。原作的快速识别由导入接口核对原始附件摘要。

`verifyExport` 逐字节比较再导出的文件和指定的规范副本，再核对 SHA-256。包内资源一致而压缩参数不同可能产生不同文件摘要，此时应单独区分包的内容与外层编码。`changeArchive` 用于生成内存中的反例，默认重新生成包内清单，使读取器能先验证清单，再由导入和重算流程发现错轨。

## 验证边界

- 从原作选择试拍，保持 F35 的原始位置、旋转、缩放和 Hold 保护键。比较 F36 至 F51 的 16 个自由运动键，核对演员、手势、交接设置、镜头、场景和资源未随换档改变。
- 按错文件名和逆序模板库打开副本，分别测自动换档与指定档位。模拟预览后放弃、确认、两次撤销、两次重做，逐次重算再导出。
- 验证错误原档摘要、模板附件互换、旧报告错配、不同档或跨作品缓存、同一作品同帧不同试拍、缓存中单个位置改动、移除整轨摘要，以及改过保护键、演员位置或运动轨的包。直接调用 `savePackage` 的检查同时覆盖两种档位。
- 缓存测试使用 `renderStage` 返回的 `nativeReceipt`。外形档要求提供该摘要。旧档为兼容旧调用方仍允许无摘要的缓存，因此这里的旧档检查适用于工作台保留摘要的调用路径。不要剥离摘要或直接拿未验证的外部缓存进行保存。
- 检查对象是这里两份真实工程和本机版本下的重算结果。摘要用于识别输入及缓存错配，没有验证发布者身份。未启动 Unity，未重新测量演员蒙皮、音画同步或浏览器交互。
