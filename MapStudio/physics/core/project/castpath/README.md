# 接近道具与退手时的避让

沿用 [握面试排](../casttrial/) 的两件实作，提前引导还没拿物品或刚刚松手的一侧绕行。第 20 至 27 帧接手，第 27 至 35 帧退手，只写两段内部的 13 个键。保持交接帧、持物手、腕世界朝向和道具轨迹。使用 [离线规划与两端肘向](../fadewrist/README.md) 和既有 EX1 读取器。未修改公共引擎，不需要 [减权实验](../castfade/) 的播放器改动。

```js
import {stableRehearsal} from '../fadewrist/transport.mjs'
const preview = await stableRehearsal(packageBytes, receipt, {states,world,target})
// 由播放器回放 preview.bytes 并核实蒙皮后，才进入确认另存界面。
```

三份输入均为同一握面试排的 JSON 字节。世界位置与目标增量使用播放器的米制坐标，求解层负责 X 轴反射。求解两端之间的腕点，再用两端参考姿势重建肘弯方向，反推两段骨骼旋转。换动作、交接时间、走位、骨架或物体须重采。此轮包含两件握面试排和一件已有 EX1 对照。前者脚本仅加一条轨，后者用于原样回归。

## 同机位复核

|作品|握面版全段最大腕步长|绕行后最大腕步长|只改腕目标的退手最大肘步长|稳肘后的退手最大肘步长|稳肘后整帧 / 帧间相交数|
|---|---:|---:|---:|---:|---:|
|伸手与交接|357.32|71.73|192.19|42.16|15 / 23|
|领航罗盘 · 穿戴与递交|334.91|67.33|182.91|37.66|43 / 50|

步长单位毫米，作品每秒 24 帧。稳定肘向后，相对前臂的腕转单步峰值为 35.17°，两件均出现在更早的第 13 帧。153 帧中，586 个未修改的手部样本和全部道具网格逐顶点相同，匹配独立 [实采复算](../fadewrist/native.py)。待接手和刚松手的自由手面对其他三只手及道具，合计 30 个帧间区间的线性蒙皮检查均无交叉或未决。关键帧、手面和原作版本分别核验。

仍有持物接触问题。伸手作品第 34 至 48 帧仍然穿插。穿戴件第 15 至 20 帧、第 34 至 70 帧都有相交，放手以后仍有 22 帧，另有 47 对帧间未决。第 25 到 27 帧接手有先近后远。此处比较的左栏是上一轮握面版，已相对初始原作有约 20 毫米道具偏差。最初原作对照在 [交接审片](../castdesk/README.md)。另保留的第 0 件仅作回归，重采与上一轮修正后四份文件摘要一致，相对最初原件仍有腕角异常和微小非目标差异。

## 实测证据与复现

从 MapStudio/physics 运行。$p 为私有 CinePhysics-1213/core/project。播放器使用独占的无图形 CPU 副本，沿用 [试排流程](../casttrial/README.md) 的确认编辑、撤销、重做、另存、重开和逆序校验。影片为播放器实际骨架与手面同机位离线绘制，正反原速各三段，两轮 960 帧播完，无丢帧。重跑替换输出编号，凭据表 sets.mjs 固定为本次核验记录。

|方式|fadewrist 下的输入|castpath 工程生成 / 实采|同机位片段及回看记录|
|---|---|---|---|
|只改腕点|targets-nuQx9C|build-ytcc5t / host-4mpcuv8o|series-w22h_ehf/film-ekurqb_n/watch-33Z6bS|
|两端肘向|stable-gJLeJA|build-sISVC5 / host-faq5kx7c|series-rj3pm8i8/film-9e0wvlno/watch-HRsDt0|

```powershell
$env:SWIVEL_HOME=$p
$s='core/project/castpath'
node --test "$s/capture.test.mjs"
python -B "$s/player.py" verify host-faq5kx7c
node "$s/build.mjs" $p "$p/fadewrist/stable-gJLeJA"
python -B "$s/player.py" build-sISVC5 play-2552dxtt
python -B "$s/screen.py" "$p/castpath/host-faq5kx7c" "$p/castpath"
```

各 host 内编号 1、2 的 -saved.directorpack 为实际播放器另存件。独立核验只需测试与 verify。加载器还会从原始采样重新生成试排包，以核实每个键与影片归属。
