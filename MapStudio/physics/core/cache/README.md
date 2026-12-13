# 镜头原始帧缓存

[模块](index.mjs) 只用 Node 内置 API。传入完整 `cine/take@1`、宿主后端版本和源码 SHA-256。缓存写入每个作品帧的全部字段，保留类型数组、负零和 undefined。读取无需实例化物理系统。输入仍是可编辑工程，缓存只读。

```js
import {createTake} from '../../index.mjs'
import {openCache,writeCache} from './index.mjs'

const options = {directory, source, backendVersion, sourceFingerprint}
const seal = writeCache(options, createTake)
// 由宿主把 seal 放进可信的工程索引。下次使用当前版本和当前源重新计算 options。
const replay = openCache(options, seal)
try {
  const last = replay.at(replay.length - 1)
  const first = replay.at(0)
} finally { replay.dispose() }
```

- `directory` 是宿主预建的本机绝对目录。文件名来自源和身份摘要，工程内不解析任何文件路径或插件。版本字符串非空，指纹为小写 64 位十六进制。后端参数、资产或求解器版本若由宿主另行绑定，需一并计入指纹。工程应为纯 JSON 数据，保留字段顺序。V8 版本、工程元数据或字段顺序变化均可能失效。
- 写完后用同目录硬链接发布，文件系统须支持硬链接。重名报错，不覆盖。宿主单独保护返回的 `seal`，不要从收到的缓存文件读取它。它是索引的 SHA-256，索引包含每帧的长度和 SHA-256。外部同时替换缓存和宿主可信索引超出此校验范围。只使用本机可信宿主写出的缓存。
- 打开时完整扫描，拒绝索引损坏、长度不符、帧校验失败和来源不符。随机读取按偏移直达目标帧，反序列化前复查目标帧，返回独立值。读坏后关闭句柄。失效时回到原工程新建时间线，用新目录重建，旧文件保留。同步 API 适合放到宿主的后台任务中。

## 复测

仓库根目录执行。测试和实跑均单进程。仅在 `$HOME/Documents/ZaojingReview/CinePhysics-1213/core/cache` 追加新目录。第二条命令打印新目录名，第三条传其末尾的 `run-*` 标识。版本变动后应先重建。

```powershell
node --single-threaded --test --test-isolation=none MapStudio/physics/core/cache/cache.test.mjs
node --single-threaded MapStudio/physics/core/cache/run.mjs
node --single-threaded MapStudio/physics/core/cache/run.mjs run-UJTtbD
```

Node 24.13.0，读取 `ensemble02` 的交接落地和船坞样本。原版、移位、撤销合计 528 帧，另做 48 次非顺序读取。[首次验证](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/cache/run-UJTtbD/report.json) 和 [新进程重开](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/cache/reopened-rKRjbh/report.json) 均逐帧与新建 `createTake` 深度相等，六个摘要也都匹配主线存档。四份缓存合计 30.05 MiB，撤销复用原缓存。[六项测试](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/cache/run-UJTtbD/tests.tap) 全过。

| 移位镜头 | 帧数 | 新进程打开并校验 | 缓存顺读全段 | 重新求解全段 | 8 次跳读合计 |
|---|---:|---:|---:|---:|---:|
| 交接落地 | 52 | 56.1 ms | 16.6 ms | 240.8 ms | 6.5 ms |
| 船坞 | 124 | 44.5 ms | 325.2 ms | 2216.5 ms | 14.6 ms |

表内顺读与求解只计各自的 `at` 调用，不计绘制。实测包含操作系统文件缓存，单次时长不能作为引擎实时帧率。
