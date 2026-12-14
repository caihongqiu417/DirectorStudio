# 联动工程保存保护的私有构建接入

[build.py](build.py) 提供两个入口。原构建用 `install_guard(src)`，检查完整编译时用 `compile_private(host, area, unity)`。本次只编译临时程序集。未启动 Unity 或播放器，未复制播放器、运行依赖或作品包。

## 接到新的私有构建

将 `core/project` 目录加入 Python 模块搜索路径。在原 [bundle/player.py](../bundle/player.py) 的新私有构建流程里，先用 `bridge.install` 加入联动支持，再用 `guard.protect` 加入保存、另存和切换保护。已有的安装步骤各执行一次即可。

```python
from safebridge.build import install_guard

linked = install(src, approved)
extra = None
if guarded:
    protect(src)
    extra = install_guard(src)
```

保留原流程对 `LinkedArm.cs`、`History.cs` 等文件的编译配置，在写出 `build.rsp` 前追加以下一行。

```python
if extra is not None:
    rsp += '\n"' + str(extra) + '"\n'
```

`src` 指向本次可写的独立 `sources` 副本。函数调用 [saveguard/integrate.py](../saveguard/integrate.py) 的 `adapt`，改写该副本中 `Runtime/DirectorApp.cs` 和 `LinkedArm.cs` 的识别入口，加入 `SaveGuard.cs` 并返回它的路径。不会修改上游构建脚本。已发布 `adapter.json` 的旧构建、硬链接源码、重复安装或入口形状不同的构建会被拒绝。生成新宿主记录时可另外保存 `SaveGuard.cs` 与适配器的 SHA-256。

## 本机实测与复核

实测用 `ease/host-aez1mz3t` 的私有生成源码。该副本已装联动和保存保护，有完整世界骨架探针与六条已批准记录。生成它的 `player.py` 与当前构建脚本摘要不同。已核对 `LinkedArm.cs`、`bridge.py`、`History.cs`、`resave/guard.py` 和 `anglecapture/World.cs` 的摘要一致。这里只验证这个宿主配置的编译。新的地形播放器、运行时行为及界面交互需在相应宿主另测。

从快照根运行，要求 Python 3.10 以上及已有私有宿主。第一条 Python 命令只读复查现有编译，第二条重新编译到新目录，使用本机编辑器的 Roslyn 工具。可通过 `--host` 指定另一份已装保存保护的私有构建，通过 `--unity` 指定编辑器 Data 目录。

```powershell
$p = Join-Path $HOME 'Documents/ZaojingReview/CinePhysics-1213/core/project'
$src = 'MapStudio/physics/core/project/safebridge'
python -B -X utf8 "$src/verify.py" "$p/safebridge/compile-kzf_b_q0" "$p/ease/host-aez1mz3t"
python -B -X utf8 "$src/build.py" --root "$p"
```

- 实测记录在 `safebridge/compile-kzf_b_q0/result.json` 和 `build.log`。原编译参数中的 98 个程序集引用全部沿用，只改源码路径、临时输出和新增编译项。
- 224 份 C# 源码，返回码 0，编译错误 0。153 个警告的文件、行列与编号逐条匹配旧日志。新增识别器无警告。
- 新生成的 `Assembly-CSharp.dll` 有 1,348,608 字节。整个临时目录约 3.27 MB。原程序集、编译参数和旧源码摘要均未改变。该 DLL 的缓存路径在临时目录中，仅用于编译复核。
- 识别器对真实普通包、两种联动表演和损坏输入的单独测试见 [saveguard](../saveguard/README.md)。
