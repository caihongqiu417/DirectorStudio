# 退手时让肩带跟随

[固定肩腕的限制](../arcbound/README.md) 给出了骨长约束下伸肘速度的下界。这里给肩带一个小角度自由度，在递出方放手后允许锁骨转动，保留腕点和手腕方向。演员根、手指动画、接收者、物件和交接时刻不另排。肩带的解适用于有明确锁骨父节点的骨架，不能直接套到任意服装或其他角色。

## 引擎无关调用

```js
import {ease} from './core/project/clavicle/index.mjs'
const trial=ease(worldArmFrames,{
  fps:24,allowed:approvedTicks,limitDps:576,arcDeg:2,maxShiftMM:6,maxElbowMM:18
})
console.log(trial.changed,trial.before.peaks,trial.after.peaks)
```

每个作品帧给 collar、upper、lower、hand，分别是锁骨基点、上臂、前臂和手腕。每项 p 为三维世界米制坐标，q 为世界四元数 xyzw，右手系。allowed 为逐帧布尔数组。首尾帧固定。弯曲平面退化或有伸长风险时跳过候选。每侧在 arcDeg 内离散 steps 个角度。maxShiftMM 与 maxElbowMM 限制上臂根和肘的偏移。沿锁骨与腕形成的平面旋转，用原肘面重解腕部目标。动态规划惩罚超过 limitDps 度每秒的局部肘转和额外移动，spareDeg 为腕、锁骨与上臂单步转角相对旧峰值的容许增加，默认零。速度目标是软约束，当前算法不保证达标。返回新数组，未写工程。测试包括空许可、反向、镜像和骨轴不变。

## 实测

以本地证据 core/project 为根。两件 24 帧每秒作品使用同一组演员。原作来自 exchangehost/host-i402lsz1，前一版为 swivel/host-gm4mfemp。以肩点和肘位置改动较小为由，选用 plan-eccnJC 中 small 的参数作原生试拍。另两组只做了数值试算。build-SQwU1M 与 host-3ger8pzi 在 clavicle 下。独立 CPU 播放器逐件做了打开、移除、撤销、重做、改时间和位置、损坏轨道拒绝、另存并重开。两件各核对正序和逆序 52 帧，结束时私有播放器程序集已恢复。公共播放器未动。

|相对缓转版|罗盘|青釉杯|
|---|---:|---:|
|调整范围|F28–31|F28–34|
|肩点最大位移，毫米|2.439|3.002|
|肘点最大位移，毫米|16.728|14.611|
|单步肘相对转角峰值，度|31.605 → 24.040|29.879 → 24.031|
|单步肘位移峰值，毫米|70.833 → 53.584|40.180 → 38.967|
|相邻帧肘相对转角，度|F32 8.884 → 14.488|F33 14.383 → 19.718|
|腕弯局部最大增量，度|0.331|0.290|
|手部顶点最大偏移，毫米|0.850|0.852|
|袖边与手套相交增加|F29、30 各 2 对|F28、30 各 2 对|

每片各有一帧略超 576°/秒。此值是本次排练的目标，没有当作生理阈值。杯 F33 的肘位二阶差峰值 40.154 → 40.311 毫米每帧平方。腕点误差不超过 0.000300 毫米。详见 [独立逐骨校验](../collarcheck/README.md)。

* clavicle/series-46m520fl 中 parent-krdhdv8i 和 source-27um0bd5 对照缓转版和原作。两件各两机位，8 支影片按 24 帧每秒放完，合计 416 帧，回调完整，浏览器零丢帧、零超一帧迟帧。画面为实采三角形与全身骨架的离线回放。
* 全段四手与物件没有发现相交或未决。另用 surface-2374d3d16f/checked-ynd96kqe 独立分材质复算 F19–34。每版两件共 7936 组整帧、7440 组线性帧间，未见交叠或未决。
* verify-7ccfd35ca1/review-r2phzj72 复查前臂整帧。罗盘 F14–37 和杯 F18–38，含两版共 90 帧。非自身相邻部位共 3780 组未见交叠或未决。自身腕、肘交界有大量交叉和未决，表内只列按材质逐帧增加的严格相交。没有测量全身帧间相交、真实握力或最终着色。
* EX3 在 EX2 上新增肩带位姿。只允许交接后的给方单侧修正，进入播放器前验证工程与姿势，运行时核对锁骨父节点、肩点、骨长与腕点。失败时退回原动作。复检入口 shoulders(home) 读两件已核验的本地证据。每件 state 支持 preview、cancel、commit、reopen，撤销和重做同样要求确认。原件不覆盖。

## 复现

从 MapStudio/physics 运行。$p 为私有证据 project 路径，不随仓库分发。测量和构建每次生成独立目录。

```powershell
$src='core/project/clavicle'
$env:SWIVEL_HOME=$p
$c="$p/clavicle"
$env:TEMP=$env:TMP=$env:MAP_DIST=$c
$env:OPENBLAS_NUM_THREADS=$env:OMP_NUM_THREADS='1'
node --test "$src/collar.test.mjs" "$src/review.test.mjs"
node "$src/measure.mjs" $p
node "$src/build.mjs" $p plan-eccnJC
python -B "$src/player.py" verify host-3ger8pzi
```

以下用于私有播放器克隆空闲时重采及核对。用本次构建、采集和扫描的实际目录替换示例名。离线复核可跳过第一行，使用本次已有采集。

```powershell
python -B "$src/player.py" build-SQwU1M play-2552dxtt
$t="$c/host-3ger8pzi"
$b="$p/swivel/host-gm4mfemp"
$r="$p/swivel/series-yti3fyp8/report-x_u5vthk"
python -B "$src/comparehost.py" $t $c "$p/exchangehost/host-i402lsz1" $b "$p/exchangecheck/report-ysqnhh_f" $r
python -B "$src/surface.py" $b $t $c
python -B core/project/armcover/summary.py "$c/verify-7ccfd35ca1"
python -B core/project/palmcheck/check.py "$c/surface-2374d3d16f" $r "$c/series-46m520fl/report-8euxjgwh"
```
