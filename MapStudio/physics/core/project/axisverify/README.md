# 交接时的腕部复检

在 MapStudio/physics 中将 SWIVEL_HOME 设为本地证据的 project 目录。复核用到私有工程和扫描结果，本仓库只分发工具。两件作品是相同的一组演员。不能据此外推到另一种骨架或服装。

```js
import {pairs} from './core/project/axisverify/load.mjs'
const [{prior,trial,after,ticks}]=await pairs(process.env.SWIVEL_HOME)
console.log(ticks,trial.state.info,after.record.peak)
```

每件包含两组 [实际播放器试拍](../swivel/README.md)。prior 是移肘，trial 是移肘再减轻拧转。before 和 after 是两次的 [袖口近景](../sleeveview/README.md)，左栏固定为退手版。每次都从同一原作和退手版重新生成，按事先记录的摘要校验工程包、世界姿势和活动手蒙皮、前臂实面、交叠列表、视频与采样依据。两轮袖口帧序、材质、机位、左栏数据和重点帧必须一致。四手和道具的分材质记录还要求来源、检查数量、相交和未决结论全部匹配。摘要用于检出混用和意外修改，不能认证第三方作者。

本地证据在 swivel/host-gm4mfemp 和 swivel/series-yti3fyp8。source-iq1lc3au 与原作比，parent-nvyf5b0y 与退手版比。全片正反面 8 支，共 416 帧。sleeveview/film-6y0od99g 的 4 支腕缝片共 90 帧，接续 film-kk7k8q7r 的 90 帧。三组在离线软件浏览器逐支按每秒 24 帧放完，未见回调遗漏、丢帧或超过一个帧间隔的迟帧。

两件在 F24 转交。按罗盘、青釉杯顺序，给方腕弯 76.30°、64.52°。整段单步前臂轴扭峰值从 9.67°、8.14° 降至 5.67°、4.64°。F31 和 F32 仍分别有快速伸肘。即使腕点误差小于 0.001 毫米，与退手版对比，受前臂影响的手部顶点仍有约 9 毫米变化。罗盘 F16、F31 某些材质交叉面数增加。F31 袖边与手套从 44 对变为 49 对，正面估计可见长度从 63.79 变为 58.04 毫米，反面从 8.19 变为 8.48 毫米。杯 F19 从 55 对到 55 对，正面可见长度从 61.92 变为 58.30 毫米。交线长度无法换算为穿入深度。

手部材质的局部复检见 swivel/surface-479f67eeee/checked-ud7yrd4y。两件每版在 F19–31 合计 6448 组整帧、5952 组线性帧间检查。前臂周围身体的实采见 armcover/verify-f4a05b96b5/review-kgzyhqdk，限两件的 F14–37 和 F18–38 整帧。没有测量全身帧间相交或握力。详见 [轴角重算](../twistplane/README.md)。

```powershell
$env:SWIVEL_HOME="$root/project"
node --test core/project/axisverify/axis.test.mjs
python -B core/project/swivel/player.py verify host-gm4mfemp
```
