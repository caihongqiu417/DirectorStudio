# 双指握持预览

输入采用已做道具微移的两次真实手部采样。递出手的拇指和食指各改三个局部转动。原道具、演员走位、肘腕和退手轨保持不变。仅供预览，关闭叠加即可恢复。**结果是原始蒙皮加局部增量后的几何预测，原生重采另验。**

本机目录为 `~/Documents/ZaojingReview/CinePhysics-1213/core/project/`。以此为起点，输入是 `holdhost/play-uqau3gyg/` 和 `retreat/world-1opy8km6/` 关联的压缩顶点。最终输出在 `fingertarget/taper-j445ixw2/`。其中 [正面原速](~/Documents/ZaojingReview/CinePhysics-1213/core/project/fingertarget/taper-j445ixw2/front.mp4) 与 [反面原速](~/Documents/ZaojingReview/CinePhysics-1213/core/project/fingertarget/taper-j445ixw2/back.mp4) 各含两条 52 帧动作，24 帧每秒。左侧画原始全身骨架，中间与右侧以同一机位跟随掌心，分别画实采与预测网格。杯把会挡住部分手指，请同时看正面。视频为 CPU 几何调试画面。

## 交给播放器

读取 `0.target.json` 或 `1.target.json`。协议为 `cine/finger-target@1`。先将作品文件 SHA-256 与 `copy` 比对，再检查 `source` 中的原生采样、世界骨链、微移后网格和手指标签摘要。作品或原生输入变更后重算。轨道本身的 SHA-256 在同名 `.check.json` 的 `target` 中。

调用顺序参见采样版 `sources/ReadbackProbe.cs` 与 `sources/Pads.cs`。每次 Seek 先恢复上一帧临时改动，运行作者轨、交接、退手约束和 PreviewFit。通过 `app.Stage.FingerMap(cue.giver,cue.giverHand)` 找到实际手。检查 actor、side、tick，再在 ActorHandGrip 内部查 `fingers[d].joints[j]`。d 为 0 拇指、1 食指，j 为 0 近节、1 中节、2 末节。先验证所有关节再一起写。空数组表示本帧无叠加。

```csharp
// 仅在局部原生姿势与 before 一致时应用，所有分量按 x y z w 读取。
var q = fingers[d].joints[j].localRotation;
if (Mathf.Abs(Quaternion.Dot(q.normalized, key.before.normalized)) < 0.9999999f)
    throw new InvalidOperationException("Input pose changed");
fingers[d].joints[j].localRotation = (key.before * key.delta).normalized;
```

Unity 原生局部旋转后乘，保留 raw 和 applied。无需对四元数翻转 X。世界几何单位为米，报告距离换算为毫米。对每个时间点直接寻址。采集时在叠加后调用 SampleLocals、CaptureAngle 和 Geometry，倒序复测。相邻变化按增量四元数短弧角度计算。

## 结果与边界

F9–14 来自道具微移记录的连续活动区间，前后各 6 帧缓入和缓出，F3–20 共 18 帧有键。F21 起回到原轨，F24 交接及 F36 松手沿用输入。以下按末节指腹候选面量到实物三角面的最近距离。

|作品|F12 拇指前后 mm|F12 食指前后 mm|目标段最远 mm|最大调整角与帧间角|四手和道具整帧最小间隙|
|---|---|---|---|---|---|
|0 罗盘|33.630 → 1.319|55.402 → 1.116|2.404，F14 拇指|37.19°，8.52°|0.356 mm|
|1 青釉杯|12.396 → 1.343|18.361 → 1.311|2.296，F14 拇指|36.70°，7.95°|0.255 mm|

每条核对四手与道具的 10 组整帧距离和 51 个相邻区间的顶点线性扫掠，报告未决与相交均为零。手掌参考垫与指腹是不同位置，F12 的掌垫距离仍为 4.188 和 11.969 毫米。预测中已改各帧及相邻区间的 1/4、1/2、3/4 采样点，拇指与食指关联的同手露指相交为零。原始整帧同手露指相交 17 对，其他材质 33 对。手套仍有相交，目标段罗盘 0 对，杯 22–32 对，过渡段最多 33 对。统计排除共享顶点或同位置接缝，数量不增加仍可能是不同面相交。未做同手连续碰撞证明或手套布料解算。人体运动、负载、抓握稳定性和指腹压力也未被该测试证明。

原生蒙皮在 GLB 逆绑定与同序三角面核对后，纯指骨顶点基线最大偏差为 0.000730 毫米。用末节主权重和弯曲侧的朝向选取片区，实际道具最近面可能在关节侧面。原生布局没有显式的指腹解剖标签。镜像、换位和旋转后再应用同一组局部键，目标片区距离最大差 0.000032 毫米。倒序对有键的 18 帧重算整帧摘要，其他 34 帧核对无改动。恢复三角面后摘要一致。这些结果只说明已有骨架的重放一致性。两包使用同一递出演员，不能替代其他骨架的重标定。

## 求解与复测

参考 [ContactOpt](https://arxiv.org/abs/2104.07267)、[公开代码](https://github.com/facebookresearch/ContactOpt) 关于手和道具表面接触的做法，以及 [Buss 与 Kim 的阻尼逆向运动学](https://mathweb.ucsd.edu/~sbuss/ResearchWeb/ikmethods/SdlsPaper.pdf)。本地实现用实际权重做前向蒙皮，按原生关节偏转估计屈曲轴，用增量雅可比和带界二次优化共同约束两指。物面采样只用于求解。随后按三角面重算间隙，检测邻指。横摆朝中指的一侧限于屈曲量的 0.30 倍，过渡期按离中性姿势的时间进一步收窄。这个比例是该组实验的可调参数。

已淘汰的单指独立解在杯 F14 产生 22 对手与物件交叉面，记录在 `.fit.json` 的 independent。双指无横摆限制的 `fit-xo6zqb5p` 在杯 F15 产生 79 对同手手套交叉。固定横摆限制的 `guard-6xxk00c_` 在 F5 仍有 37 对。最终版保留杯 F14 指腹 2.296 毫米的可见间隙来减少手套褶叠。复核阈值 2.5 毫米和 9 度仅用于这份预览回归。

在仓库根运行，使用 Python 3.14、NumPy、SciPy、.NET 10，影片另需 Pillow、FFmpeg 和微软雅黑。以下命令只写私有目录，不启动播放器。

```powershell
$p='MapStudio/physics/core/project/fingertarget'
$r='~/Documents/ZaojingReview/CinePhysics-1213/core/project'
$job="$r/holdhost/play-uqau3gyg"
$area="$r/fingertarget"
$env:TEMP=$env:TMP=$env:MAP_DIST=$env:DOTNET_CLI_HOME=$area
$env:OPENBLAS_NUM_THREADS=$env:OMP_NUM_THREADS='1'
$env:PYTHONDONTWRITEBYTECODE='1'
python -B -X utf8 "$p/test_preview.py" "$area/taper-j445ixw2"
python -B -X utf8 "$p/plan.py" $job $area 0.30 --taper
$out=(Get-ChildItem $area -Directory -Filter 'fit-*' | Sort-Object CreationTime -Descending | Select-Object -First 1).FullName
python -B -X utf8 "$p/check.py" $job $out
python -B -X utf8 "$p/replay.py" $job $out
python -B -X utf8 "$p/test_preview.py" $out
python -B -X utf8 "$p/movie.py" $job $out
```

脚本按 0、1 两份示例调用。更换工程时由宿主提供本地 Casting、同格式交接数据、已验证的全帧基底和连续微移区间。预览数据缺失、原有骨链弯曲轴不明确或拓扑不一致时应停止，不能从画面猜关节。
