# 造境镜头实测 · 周转箱落水

用已有工程《潮线以西 · 晚班交接》的周转箱、场景坐标、水面和地形，单独编排一个 8 秒的测试镜头。先把箱子调到水上方，再让接触代理抬起和松开它。第二版只把箱子沿 Z 轴移开 1.2 米，手仍走同一条轨迹。第三版保留水波与浮力计算，关闭回传给刚体的冲量。第四版撤销换位，逐帧对比原镜头。

## 如何运行

从仓库根目录打开 PowerShell。需要 Node、[刚体模块](../../rigid/README.md)的 Rapier 依赖，以及造境工程和它对应的交换包。录片另需 Python、NumPy、Pillow、OpenCV、微软雅黑和带 libx264 的 ffmpeg。默认目录结构如下，换机器时可调整 `ZAOJING_REVIEW`。

```powershell
$env:ZAOJING_REVIEW = 'C:/Users/26349/Documents/ZaojingReview'
$env:RIGID_HOME = "$env:ZAOJING_REVIEW/CinePhysics-1213/rigid"
$root = "$env:ZAOJING_REVIEW/CinePhysics-1213/core/map-example"
New-Item -ItemType Directory -Force -Path $root | Out-Null
$env:TEMP = $env:TMP = $root
node MapStudio/physics/core/map-example/run.mjs
if ($LASTEXITCODE) { throw '物理验证失败' }
$out = (Get-ChildItem $root -Directory -Filter 'release-*' | Sort-Object CreationTime -Descending | Select-Object -First 1).FullName
python -B MapStudio/physics/core/map-example/review.py "$out"
```

输入是 `dock-shift01/dressed.zaojing` 和 `engines/dock-v2/exchange/`。每次运行写入独立的 `release-*` 目录。只读原工程和网格。程序用 `createSession` 模拟预览、丢弃、确认换位、预览撤销和确认撤销，确认只改变测试会话。录片脚本读取默认四版结果，拒绝覆盖同名视频。

单独复跑换位版时可执行以下命令。也能复制一份镜头 JSON 修改后再传入。位置和相对高度用米，质量用千克，帧号从 0 开始。`position` 控制箱子起点，`gripStart` 控制手部轨迹的参考位置，`release` 是松手帧。脚本会核对工程版本，并在新目录保存 `custom.shot.json`、`custom.frames.json` 和报告。

```powershell
node MapStudio/physics/core/map-example/run.mjs "$out/moved.shot.json"
```

## 最小接法

[run.mjs](./run.mjs) 的 `shot()` 展示完整接线。先用 [scene](../../scene/README.md) 读工程、生成质量层和碰撞代理，勾选动态箱体。把同一对象编号交给场景轨道的 `liveIds`、刚体和[水面](../../environment/README.md)探针。时间线的最小调用如下，`sampleAction` 返回本帧初始物体、手关节和抓放事件。

```js
import { createTimeline } from '../index.mjs'
const timeline = createTimeline({
  fps, length: 192, interval: 12, dynamicIds: [id],
  systems: { scene: sceneTrack, rigid: rigidWorld, environment: field },
  sample: sampleAction
})
try {
  const entered = timeline.at(26)
  const beforeRelease = timeline.at(17)
} finally { timeline.dispose() }
```

场景采样后沿用刚体算出的动态位姿，水面冲量从下一帧生效。刚体每秒走 144 步。工程每秒 24 帧，镜头共 192 帧。每版记录所有帧的摘要，再依次回拖到 17、18、115、1、191、0 帧，逐一核对整帧数据。另查每帧所有物体的网格编号、缩放、静态位置和朝向，以及箱体锚点和碰撞代理是否跟上。结束后核对工程文件、初始场景、网格顶点和三角形索引的摘要。

## 实测证据

本机结果在 `C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/map-example/release-KXGC7T/`。打开 `compare.mp4` 看同一机位三栏对照，`f017.png` 和 `f038.png` 可定位松手前和入水后的区别。`source.json` 存工程、网格摘要和探测到的水深，`object.json` 是箱子网格，`report.json` 存每版指标。四组 `*.shot.json` 与 `*.frames.json` 分别是可编辑参数和逐帧轨迹、事件、水波剖面、浮力及冲量。

| 镜头 | 手与箱子初始间隙 | 抓放 | 入水帧 | 最后一秒平均箱心高度 |
| --- | ---: | --- | ---: | ---: |
| 原镜头 | 1.51 毫米 | 第 0 帧抓住，第 18 帧松开 | 26 | 0.086 米 |
| 沿 Z 轴移开 | 1071.13 毫米 | 第 0 帧抓空 | 7 | 0.087 米 |
| 关闭回传 | 1.51 毫米 | 同原镜头 | 26 | 约 −0.732 米 |
| 撤销换位 | 1.51 毫米 | 同原镜头 | 26 | 0.086 米 |

原镜头水波峰值 7.86 毫米，换位后 8.44 毫米。原镜头最后一秒平均浮力 97.09 牛，重量 96.14 牛。四版回拖的 24 次抽查都与顺播一致。撤销和原镜头的全部 192 帧摘要一致。工程 16 个实例、437415 个三角形，源文件和网格校验通过。视频为 H.264、1440 × 756、24 帧每秒、8 秒，缓存后按作品帧率编码。现场单线程解码检查完整读出 192 帧，机器繁忙时测得 0.56 倍速，未验证交互实时播放。

另从 `moved.shot.json` 独立复跑，得到同级 `release-mTRK4s/custom.frames.json`，与 `moved.frames.json` 逐字节相同，SHA-256 为 `3a25f0dd369e40b2433e56594993c4f929601482de36a1ebb5b8a1fe95853eac`。

## 这次检验的范围

- 选用真实周转箱 GLB，抓点设在箱沿。手是半径 55 毫米的球，15 帧内抬高 8 厘米。导演给出抓放时间，由实际距离决定抓到还是落空。表中测的是球到网格表面的距离。没有真人动捕、手指蒙皮或自动推断抓握意图。
- 箱体碰撞用包围盒，浮力用半径 0.22 米的单球近似。仅测试 4 米见方、网格间距 0.08 米的水域，未模拟箱子进水、翻转积水和整片海面。视频按实际网格、刚体位姿和实测水位剖面绘制正交侧视图，省略纹理及远景。
- 早期关闭回传时箱子穿过了没有刚体代理的地形。现从工程网格在 X=22、Z=0 向下取水面和地形交点，水面 Y=0，底部约 −0.952 米。按此深度放一块局部平底碰撞盒，终帧箱心距预期落点小于 2 毫米。其他坡度、岸边和大幅换位需重做地形代理。最初 120 帧仍在起伏，延长到 192 帧后再验最后一秒受力。
