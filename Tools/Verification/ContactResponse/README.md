# 接触后的表演与动作朝向

在演员自己的动作轨上排好抬臂，在战斗片段的「受击／防守动作」选择「格挡后受力」。在「表演打点 · 动捕与收势」中选择「接触反应 · 从实际接触开始」。导演按原速回放，手先抬起，碰到对手后才出现受力。两人错开时仍演起手、准备和收势。示范的准备动作来自 CMU 76_04，受力动作来自 KayKit Adventurers 的 Block_Hit。可在同一入口选其他已导入、具有人形映射的动作。[同一演员与镜头的修改前后](受力动作-同机位修改前后.mp4) · [两位演员分别接招和落空](受力动作-两位演员与落空.mp4)

在动作检查器选中准备动作，点击「按演员朝向对齐动作」。这个按钮把动捕裁剪入点的身体正面转到导演为这个演员选的朝向。「按当前动作速度重排本段路点」仍用于需要重拍走位的情况。本次实测准备动作的入点朝向差为 100.5858°。按钮只更新该动作的源水平朝向，演员两条走位键、转身角度和其余动画字段逐项相同。撤销后恢复原角度，重做、保存、关闭并重开后仍保留对齐结果。[动作朝向与手臂遮罩实测](关节遮罩与朝向.tsv)

在战斗检查器把「受力强度」从 0 调到 0.5，再调到 1。这个值控制实触后受方动作层的混合权重。选择「只覆盖上身 · 保留底层步态」，可以让导演刚排好的下身继续承重。在接招取样设置中把「肩臂滞后（帧）」调到 3，会让肩臂比骨盆稍后抵达同一个动作里的姿势。各层复用现有动作取样、遮罩和关节曲线。可对照 Unity 的身体分层和 ozz 的逐骨权重示例理解叠加次序。[Unity 动画分层](https://docs.unity.com/en-us/engine/6000.0/manual/animation-section/animation-mecanim/animation-animator-controller/animation-state-machines/animation-layers) · [ozz 部分身体混合示例](https://guillaumeblanc.github.io/ozz-animation/samples/partial_blend/)

### 实测的手臂和重心

两份隔离测试运行相同 40 帧工程，每秒 24 帧。表中的手腕位移是第 10 至 28 帧相较于该演员只播准备动作时的最大距离，两个演员分别测量。骨点在角色的实际世界坐标中采样；这里的位移表示表演差异，支撑脚的滑距另需按同一承重段测量。

| 受方 | 接触结果 | 强度 0 | 强度 0.5 | 强度 1 | 错开后 0 / 0.5 / 1 |
| --- | --- | ---: | ---: | ---: | --- |
| Einar | 第 9 帧格挡 | 0 cm | 18.71 cm | 34.00 cm | 均为 0 cm |
| Sintel | 第 10 帧普通命中 | 0 cm | 15.42 cm | 28.72 cm | 均为 0 cm |

以前 Einar 在接触前的第 7–8 帧，腕部最多偏离导演准备动作 33.63 厘米。强度设为 0 时，已经选好的受力片段仍使手腕移出 31.85 厘米。此次实测中两项偏差均为 0。Einar 满幅全身动作的骨盆位移为 7.05 厘米；改成仅上身，骨盆与双踝相对底层的偏差均为 0。增加 3 帧肩臂时差时，两位演员的手腕轨迹分别改变 1.59 和 1.37 厘米，髋和双踝轨迹保持一致。两位演员都测过正放、从最后一帧逐帧退回以及整段错开。8 个受测骨点的位置、局部转角在正反向相同。[骨点与三档强度结果](接触与落空实测.json)

动作来自同一手臂的动作层、通过肘关节的全身动捕或有效的手臂姿势键时，程序抬手按剩余权重介入。只排腿、对侧手臂，或者关键帧延迟还没到时，原程序抬手仍生效。测试也覆盖了接招素材为空的手排准备姿势。肩臂和髋的表演幅度由导演选入的素材与曲线决定。本次 KayKit 素材为 16 个变形关节，交换演员后仍能看出手指细节与接触后局部受力的局限。

### 客户端与复测

这里的两条影片来自在发行播放器副本中编译待测源码并插入记录探针的运行，完全解码后均为 40 帧。第一条片子由同机位的两个运行版本并排。第二条上排是 Einar 接招与 Einar 错开，下排是 Sintel 接招与 Sintel 错开。两排均使用相同的宽机位。[影片尺寸、帧率和 SHA-256](原速复拍.json)

从 06 发行包取得《前伸-左臂接触.directorpack》，在仓库根目录运行。验证程序需要带编译缓存的 Unity 6.2 项目、Python、NumPy、Pillow、FFmpeg 和一个已完整解压的 Windows 播放器。将示例中的路径和修订替换为实际位置。按下面顺序串行运行，改前基线固定为 825334b。每次采样会在系统临时目录创建独立播放器。

~~~powershell
$qa = 'C:/Temp/DirectorResponseQA'
$pack = 'C:/Temp/前伸-左臂接触.directorpack'
$player = 'C:/Temp/DirectorStudio-06/DirectorStudio.exe'
python Tools/Verification/ContactResponse/verify.py study --revision 825334b --variant before --actor Einar --record --out $qa --pack $pack --player $player
python Tools/Verification/ContactResponse/verify.py study --actor Einar --record --out $qa --pack $pack --player $player
python Tools/Verification/ContactResponse/verify.py study --actor Sintel --out $qa --pack $pack --player $player
python Tools/Verification/ContactResponse/verify.py masks --out $qa --player $player
python Tools/Verification/ContactResponse/verify.py film --out $qa --player $player
python Tools/Verification/ContactResponse/summarize.py $qa
python Tools/Verification/ContactResponse/compose.py $qa
~~~

测试记录含一次额外的重复启动失败。先前的关节遮罩、源朝向试验正常完成，记录已落盘。之后再用从构建目录复制的播放器启动时，Unity 6000.2.6f2 在 Mono、PhysX 初始化后读取副本的 DirectorStudio_Data/level0，报告文件损坏和 Position out of bounds，随即崩溃，未开始读本次工程。未确认该副本损坏的原因。对照数据取自前一轮正常完成的测量。改前基线的三档近身与影片均已测全，整套回归中未完成的最后两档旧版落空略去。两位演员的修改后九组条件均已完成。[成功回执与重复启动错误摘要](运行回执.txt)
