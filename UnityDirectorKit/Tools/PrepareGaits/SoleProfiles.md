# 从鞋底网格标定步态

埃纳尔的左靴取 37 个原始蒙皮顶点，右靴取 35 个；骑士每只鞋各取 17 个。打开 `DirectorSkeletons/EinarSoles.asset` 或 `KnightSoles.asset` 可以看到对应预制体、鞋跟和前掌的点号，每个顶点跟哪些骨骼及各自占多少权重，以及每段动作的左右脚曲线。标定点与骨架分开保存，换鞋的演员可以在同一份骨架映射中另挂一份鞋型资源。

## 生成鞋底标定

从包里的 `Runtime/Resources/DirectorSkeletons` 加载角色骨架，把本目录的 `BakeSoles.cs` 放入 Unity 宿主的 `Assets/Editor`。在含可写包源码的工作副本中，设环境变量 `DIRECTOR_SOLE_AUDIT` 为测量记录目录，以 Unity 6000.2.6f2 运行 `-batchmode -nographics -quit -projectPath <宿主> -executeMethod BakeSoles.Run`。命令重建这两份标定资产，同时写出每个点的原网格、顶点编号以及逐相位读数。其他角色从 `BakeSoles.Measure` 传自己的预制体、骨架、片段、缩放、朝向；有实测坡度的片段可另传以度为单位的查表。把 outputFolder 指向自己项目中的可写资产目录，可以单独保存外观。资源可以在 Unity 的 Inspector 里手工改。

选点在模型的逆绑定姿态中进行。投影踝到趾的方向，在靠近地面的鞋面上分别取约 14%、71% 鞋长处的实际顶点，再沿九个向下倾斜的方向找鞋底边缘。随后让角色穿着这双鞋逐段播放全部已登记动作。对 96 个相位的全鞋候选顶点，用水平及前后内外倾斜的九个平面检查轮廓：若最低处比已有点低过鞋长的 0.5%（本次约 1.6–1.7 毫米），便把该处的实际顶点加入轮廓。例如靴头向下翻转时，绑定姿态的最低点可能已经退到靴头上方。多个方向可共用一个点。逐帧根据原始骨骼绑定和蒙皮权重变换这些顶点，能跟随弯曲的脚趾。编辑器分别用 `SkinnedMeshRenderer.BakeMesh` 对同编号渲染顶点测量，两个外观、九个片段、每脚每片段 96 个循环采样点，差异最大 0.0006 毫米。这个数只衡量所选顶点的位置，不代表整个靴底或整条腿的误差。[Unity BakeMesh](https://docs.unity3d.com/6000.2/Documentation/ScriptReference/SkinnedMeshRenderer.BakeMesh.html)

## 跟、掌和摆动脚

求解器分别读取鞋跟和前掌。脚跟先落而前掌还抬起时，两处可以有不同的约束强度。Kovar、Schreiner 和 Gleicher 的论文讨论了单跟、单掌和双点约束切换时的脚踝方向。这里沿用接触点划分，支撑曲线由当前美术资产估计。[作者论文与演示](https://research.cs.wisc.edu/graphics/Gallery/kovar.vol/Cleanup/)

对每个已登记的循环，`BakeSoles.MeasureClip` 采样真实可见鞋底。先减去当前片段已登记坡面的高度，再从每只脚后摆时的较低鞋底估计支撑高度。跟或掌离支撑面越高、向前摆动越快，其权重越小。高度阈值按该角色鞋长缩放，导演拖动时间线时按当前动画混合器的准确片段、权重和相位插值。摆脚净空取该脚底边缘的最低高度距本片估计支撑面的垂直距离。这些数值没有使用力板；楼梯以原录像平均坡度估计方向，独立台阶高度由场景查询。

埃纳尔记录待机、走、跑及三条坡阶实采片段，骑士记录待机、走、跑。待机双脚可同时承重，两套走路和跑步均测得交替承重和离地。只有匹配预制体且实际有轨道的动作才贡献支撑权重；没有标定的全身动作会随混合比例淡出这项修正。

- [逐动作的支撑时长、摆动净空、同顶点误差](sole-measurements.json)
- [运行时的蒙皮点与混合器采样](../../Packages/com.cinematic.director/Runtime/Cast/CastPerformer.FootSupport.cs)
- [Win64 SDK 复测入口](SoleProfileProbe.cs)与[正式 D3D11 Player 读数](sole-player.json)
