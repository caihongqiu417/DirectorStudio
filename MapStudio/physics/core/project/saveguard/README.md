# 保存前识别联动工程

[SaveGuard.cs](SaveGuard.cs) 在覆盖已有普通工程或作品包之前检查文件。标题、对白、数组内容和嵌套对象里出现 `cineArm` 不会被当成顶层轨道。顶层字段解码后等于 `cineArm` 就保护原件，即使值为 null、格式有变或字段名使用 Unicode 转义。重复键、截断数据、损坏的清单、同名包内文档等无法可靠区分的情况也禁止覆盖。

原版另存、修改后降级、首次创建使用独占提交、撤销与切换失败的恢复仍由 [resave](../resave/README.md) 负责。本次只新增识别与接入代码，未修改播放器、公共工程或既有补丁。

## 接入私有构建

只把 `SaveGuard.cs` 加入与 `DirectorApp` 相同的程序集。[integrate.py](integrate.py) 的 `adapt` 接受两个已接入的源码字符串，返回修改后的字符串，不自行写文件。下面的 `src` 必须指向新建的私有源码副本，`rsp` 是该副本的编译参数。将 `core/project` 放入 Python 导入路径后，在 `bridge.install(src, approved)` 和 `guard.protect(src)` 之后调用。

```python
from saveguard.integrate import adapt, SOURCE

host = src / 'Runtime' / 'DirectorApp.cs'
linked = src / 'LinkedArm.cs'
a, b = adapt(host.read_text('utf8'), linked.read_text('utf8'))
target = src / 'SaveGuard.cs'
with target.open('x', encoding='utf8') as output:
    output.write(SOURCE.read_text('utf8'))
host.write_text(a, 'utf8')
linked.write_text(b, 'utf8')
rsp += '\n"' + str(target) + '"\n'
```

保存前调用 `SaveGuard.RequireOrdinary(path, packed, ProjectPackage.CheckName)`，只有已识别的普通工程可以继续。新文件沿用原来的独占创建。联动包打开时，`SaveGuard.HasTopLevelArm(json)` 只判断是否有顶层字段。遇到转义或非规范编码的联动键仍需由原读入器严格校验，缺少标准标记时拒绝打开，不能静默降级到普通版。保留原有清单、摘要、姿态和本地批准记录检查。

## 复现

从快照根执行。需 Python 3 和支持 C# 9 的 .NET SDK。本次使用 SDK 10.0.102。临时项目关闭外部包源，只引用本机框架库。默认输出在本机复核目录的 `core/project/saveguard/check-*`，也可用 `--root` 指向另一处可写的项目运行根。

```powershell
python -B -X utf8 MapStudio/physics/core/project/saveguard/check.py
python -B -X utf8 MapStudio/physics/core/project/saveguard/check.py --local
```

第一条无需演员或作品，实测 84 项通过。第二条另外只读本机实测包及宿主的附件命名检查，编译时还会用私有播放器的基础程序集检查 C# 9 兼容性。只运行临时 .NET 控制台程序，未启动 Unity。原判断从 `resave/guard.py` 取出，与接入后的方法在同一测试中对照。每次运行会打印新的结果目录，失败返回非零退出码。

| 实测记录 | 内容 | 结果 |
| --- | --- | --- |
| `check-hqvopb_5/result.json` | 普通文本、嵌套同名、跨缓冲区转义、编码、截断、坏包、错误清单 | 84 项通过 |
| `check-ye6fcn8s/result.json` | 上述测试，加真实附件命名检查、6 份普通工程或包、两版共 4 份联动包、16 份异常包 | 111 项通过，28 份允许、83 份保护 |

真实样本取自 `resave/guard-z5t1nrp9`、`angle/check-23`、`kit-64MRnV/review/{linked,ease}` 和 `bundle/sample-OZt5dh`。本机基准中有 14 个应允许的样本被旧方法拒绝，另有 54 个需要保护的样本会被旧方法放行。这些是定向用例数量，不能估算实际发生率。已用上次私有接入源码在内存中试套补丁并检查摘要与批准表调用仍存在，未执行完整宿主编译或界面回归。

## 边界

- 使用严格 UTF-8，另接受带 BOM 的 UTF-16 和 UTF-32。要求现有项目版本及宿主必需字段，文档最多 256 MiB，结构最多 128 层，单键最多 4096 个 UTF-16 单元，当前嵌套对象的活动键总预算为 65536 个单元。超限保留原件。
- 不解压到磁盘。有清单的普通包逐个读取条目并核对 SHA-256，两份约 67 MB 的本机普通包本次耗时 213 和 235 毫秒。较大工程应评估主线程等待时间。识别到联动字段就先拒绝覆盖，无需校验所有附件。
- 旧格式可不带清单，按宿主规则检查结构及文档，无法验证未提供的摘要。本检查不替代素材加载或播放验证，也不处理已有普通文件在检查后被其他程序调换的情况。
