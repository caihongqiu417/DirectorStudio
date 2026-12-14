# 原生播放器里的持有预览

用两件已实采的退手作品验证 [holdfit](../holdfit/README.md) 的修正轨。预览只在测试宿主里给道具增加世界位移，原生接触、手掌、骨骼和演员表演均从原时间线重新求值。未写入普通道具键，未改变原作品。当前可验证动作，尚无面向导演的持久化开关。

## 本机结果

本机目录位于用户文档下的 `ZaojingReview/CinePhysics-1213/core/project/holdhost/play-uqau3gyg`。对照输入在 `../retreat/world-1opy8km6`，计划在 `../holdfit/check-RD4J1b`，正反面原速对照在计划目录的 front.mp4 与 back.mp4。视频来自同一候选轨的离线重建。另以实际播放器输出逐点复测，见 [holdmeasure](../holdmeasure/README.md)。

两段都是 24 帧每秒，F0 至 F51。只在 F9 至 F14 改变道具。每次跳帧先取得当帧未经修改的世界坐标，并核对道具编号、帧号和原坐标。SDK 编号中的 `prop:` 是类别前缀，Unity 侧的编号只含其后的部分。SDK 右手系到 Unity 只需镜像位移的 X 分量。修正只在接触求解结束后应用一次。倒拖重算的姿态和几何摘要与正向相同。关闭预览并重求值后六个改动帧逐帧恢复。两个原包的 SHA-256 在运行前后均不变。

| 作品 | F11 至 F13 最大手面间隙 | 整段最小间隙 | 实测 |
|---|---|---|---|
| 罗盘 | 1.399768 毫米 | F14，0.355902 毫米 | measure-32ev25z8/0.measure.json |
| 杯子 | 1.394557 毫米 | F6，0.254641 毫米 | measure-_7lumxom/1.measure.json |

四组手面逐字节未变。102 个帧间区间采用同顶点线性扫掠，没有相交或未决。实际道具顶点和理想平移最大误差约 0.000061 毫米。F12 杯子掌垫、拇指和食指到杯面的间隙分别为 11.969、6.048、18.361 毫米。最近的手套表面不代表夹持力或指腹接触。原生接触报告是在叠加前计算的，后续判断应使用复测的实际几何。

## 重放

在 `MapStudio/physics` 下执行。需要 Python 3.14、本机 Unity 及已有的隔离试拍目录。只使用本次 [terrain](../terrain/README.md) 新建的临时测试播放器，编译到新子目录，保留原程序集并在运行后恢复和核对。不会切换共享 Unity 工程或现有模型服务。不要与另一项测试同时使用同一个私有播放器。

~~~powershell
$p=Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'ZaojingReview/CinePhysics-1213/core/project'
python -B core/project/holdhost/capture.py "$p/terrain/play-2552dxtt"
# 如需只复核已完成的试拍
$job="$p/holdhost/play-uqau3gyg"
python -B core/project/holdhost/capture.py verify $job
python -B core/project/holdmeasure/measure.py $job "$p/retreat/world-1opy8km6" "$p/holdfit/check-RD4J1b"
~~~

试拍入口会校验计划、既有审查摘要、源工程和世界位置。命中多版本或输入被替换时中止。私有回采附加的 `*.diff.bin` 仅有改动帧，其余帧由经摘要核对的原始网格提供。测试用源码、原角色、约束工程、网格流和程序集均留在本机。
