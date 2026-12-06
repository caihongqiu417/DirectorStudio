# 双人同期拳击排演

Einar 和 Sintel 排演 InHAC 的 2PB 第 32 条。两名原表演者在同一场地完成进身、闪避和回应。作者说明东京大学录了四对职业拳手，并在论文第 3.4 节和图 5 交代了采集过程。原数据中的 2C 子集采用单人影子拳和动作图合成双人关系，本练习选的是同期录制的 2PB。[论文原文](https://www.hubertshum.com/publications/tvcg2020interaction/files/tvcg2020interaction.pdf)

在 Windows 客户端选「打开可编辑作品包」，打开生成的 `同期拳击·进退对练.directorpack`，从作品第 0 帧播放。两人的动作和走位分别保存在时间线上，选中任一演员便可改动作、位置或朝向。两份作者原件也在工程动作库里。两人共用一个全身机位，便于看抬手、换重心和收势。

## 原件、许可与坐标

[Upstream](Upstream) 保留两份原始 BVH、原作者项目说明及完整 GPLv3。来源为作者仓库提交 `0df1d5635e0d2aabe6d0d3ce4c06bd6aaa44d242` 中的 `dataset/2PB/D2.2 A attacks, B avoids and counter-attacks/32_C0.bvh` 和 `32_C1.bvh`。项目资料引用 Yijun Shen、Longzhi Yang、Edmond S. L. Ho、Hubert P. H. Shum 的 *Interaction-Based Human Activity Comparison*，IEEE TVCG，2020，DOI 10.1109/TVCG.2019.2893247。许可、原作者说明、原件和下述坐标调整也保存在作品包中。Einar 和 Sintel 的授权随两份演员资产分别附入。[作者的数据仓库](https://github.com/hubertshum/InHAC-Interaction-Based-Human-Activity-Comparison/tree/0df1d5635e0d2aabe6d0d3ce4c06bd6aaa44d242) · [动作数据的 GPLv3](Upstream/COPYING)

两份录制都有 99 个样本，每个样本相隔 0.0166667 秒。以厘米读取髋根位置时，两人最初相隔约 1.68 米。两份文件各自把第一帧的绝对髋位置又存入了层级的 ROOT OFFSET。片场求世界位置时会将静态偏移加上平移通道，直接使用原件将把初始距离加倍。导入配方只将这一项偏移设为零。它保留了全部 99 帧的位置与转角，也保留了全部子骨骼静止偏移。原骨名 `LeftShoulder1` 经过工作台已有的关节映射对应到左锁骨。两副骨架均未记录独立颈骨、手指与脸。

## 重新制作与检查

在工程根目录运行以下命令，需要项目使用的 Unity 6.2 Windows Player、现有选角练习包、NumPy 和 FFmpeg。脚本在私有客户端副本中调用工作台的「双人同期动捕」命令，通过正常保存、作品包导出与作品包打开入口检查结果。正式客户端负责导出全段 24 fps 预演。输出在 `Evidence/PairedBoxing`。

```powershell
python -X utf8 Tools/Verification/PairedBoxing/verify.py
python -X utf8 Tools/Verification/PairedBoxing/release_check.py
```

第二条命令在只含作品包的临时目录启动正式客户端，逐文件核对它解到文档目录的新副本，再从该副本渲染。来源清单与实测回执保存在同一输出目录。

`measurements.json` 逐帧保留原演员的水平髋根间距和重定向后的片场走位间距。`joints.json` 逐帧记录骨盆、胸、头、两腕与两踝的世界位置。全程正放、倒拖及作品包重开后的 41 帧都回读这七个关节。两名目标演员的骨长各异，接近和收手的细节仍需结合全身回放判断。这个片段的源素材只表演拳击。

## 本次实测

Windows 06 客户端运行程序集 SHA-256 为 `a3af45fea2dd2d19db335b38c07a2d1f10cd37f5599bf5bf20f285193f51fb56`。Einar 与 Sintel 各绑定 18 个身体部位，导演可分别调整 14 个和 12 个走位键。起始两人相隔 1.6809 米。第 25 帧两人最接近，源记录中相隔 1.2924 米，目标演员的片场走位相隔 1.2757 米。41 帧中两条间距曲线的最大偏差为 2.63 厘米。倒拖和作品包复开后，两人各七个测量骨骼的最大位置差都是 0 毫米。[逐帧间距和映射回执](measurements.json)

正式客户端单独打开交付包并解出 15 个成员，包内两个原始 BVH 与作者仓库逐字节相同。用初次保存的工程和正式解出的 `project.director` 分别导出 960 × 540 全身预演，两份视频解码后的 41 帧逐帧一致。作品包 SHA-256 为 `40d8b1d9a08647377433130fcd07efbcea7a2df1cc54427e0b5d4851a1d0ec6b`。

## 从工作台排入工程的两条动捕

选 Einar，进入「表演 → 双人同期动捕」。将来源切为「工程中的两条动捕」，本方使用「进身 · 片场」，对手使用「闪避与回应 · 片场」。当走位选项显示「写入实录路点」时，默认的「两人起点 · 保留片场站位」会沿用导演排好的位置和朝向。在这份空轨场景中，Einar、Sintel 原本相隔 1.60 米并相向而立。

对于两名演员在同一录制原点采集的动作，点击「两人起点」切为「还原实录间距与朝向」，将「录制单位」设成「厘米」，再点「在当前帧给两人排入表演」。两条动作和两人的走位都会出现在时间线上。单位应取自动捕来源，例如这次 InHAC 数据的根平移以厘米保存。

在 1280×800 的窗口里，展开「录制单位」后需向下滚动属性面板才能看到排入按钮。窗口实拍中的两条工程动捕已各自指定给演员。[工作台中的两人起点与单位](两人起点与厘米.jpg)

以下命令从两名演员的空轨开始做两次独立排演。窗口坐标探针基于源码 `7c53899` 和 07 号 Windows 发行包。探针只记录布局与当前工程，点击经过系统窗口消息，保存和复开走客户端原有入口。复核程序从上游 BVH 首帧的髋位置、旋转与左右腿位置独立算出米制间距和相对朝向，再逐项与保存的路点对照。参数 `--repo` 指向有 Unity 编译缓存和已下载两位演员的仓库。

```powershell
python -X utf8 Tools/Verification/PairedBoxing/window.py --repo D:/Cdev/DirectorStudio --player "C:/Users/26349/Videos/DirectorStudio/Releases/导演片场-performance-preview-07/DirectorStudio.exe" --out "C:/Users/26349/Videos/DirectorStudio/工程同期动捕-窗口08"
```
