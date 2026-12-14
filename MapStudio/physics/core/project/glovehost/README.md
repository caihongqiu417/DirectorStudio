# 协同指节原生回读

沿用 [双指采集器](../fingerhost/README.md) 的专用 CPU 播放器与只读表演。在临时编译输入上放宽关节组检查，保留原来的姿势摘要、前姿、动捕、受力和位姿验证。一次写入必须为整组。只接受空帧、拇食两指各三节、其余三指各近节或两组一起写。先还原旧帧再求解原动作，局部旋转采用 XYZW，按 before 乘 delta 合成。重采并反向核对后立即撤除。未改用户常用播放器，也未把九键写入作品。

```powershell
# 在 MapStudio/physics 下执行。只有第一行会启动独立排练播放器。
python -B core/project/glovehost/probe.py play-2552dxtt fit-0m04a7hr
python -B core/project/glovehost/check.py host-9gzz8fgl
$p="$HOME/Documents/ZaojingReview/CinePhysics-1213/core/project"
python -B core/project/glovefit/test_glove.py "$p/glovefit/fit-0m04a7hr" "$p/glovefit/native-yklaj2in"
```

直接复查既有结果从第二行开始。采集命令走私有宿主校验，重新执行前须有原采集器使用的隔离测试环境、相同演员资料和至少 850 MB 余量。原生记录在上方项目目录的 `glovehost/host-9gzz8fgl`，两机位断网浏览器复播记录在 `glovehost/film01`。每条 104 帧，24 fps，全程回调无漏帧，软件播放未报告掉帧。

每作 52 帧中 18 帧使用九键，4 帧为邻指三键过渡，30 帧完全沿用原表演。每作 F3–20 共 69 个整帧或四分之一帧采点，五指之间十种配对均未见交叉。全程四手和物件的整帧及线性帧间扫掠均无报警。手套自身与掌缘仍有问题，杯 F14 同指手套自身折叠从 1 对增至 6 对。采点之间、换骨架及其他材质未据此宣告通过。细节见 [完整测量](../glovefit/README.md)。
