# 换持物角度的原生骨架采样

两件作品都用原生播放器重新打开，以作品帧号 0 至 51 正序、51 至 0 倒序定位。私有副本使用 `combined/private-wapinqvd` 的源码与资源，编译前移除附加手臂轨读取和姿势写入调用。未加载 `.combined.json`，未向工程增加姿势。运行时使用单逻辑核、无图形设备、关闭 GPU 蒙皮。

## 读取工作台数据

运行根目录是 `CinePhysics-1213/core/project`，本次记录在其下的 `anglecapture/run-mocat580`。在这个目录用 Node 读取 0 号样本的第 24 帧。

```js
import { readFileSync } from 'node:fs'
const take = JSON.parse(readFileSync('0.actors.json', 'utf8'))
const { tick, actors } = take.frames[24]
const { joints, hands } = actors[0]
console.log(tick, joints.RightShoulder, joints.RightUpperArm, hands.right.fingers.index)
```

- `0.actors.json` 和 `1.actors.json` 的 `copy` 是各自作品包的 SHA-256。接入前校验包、帧率和时长，按演员 ID 与帧号匹配。每帧的演员、骨点、手和手指名称均与 `combined/check-16` 对应作品第 24 帧核对。该参考只提供命名和顺序。
- SDK 为右手系，Y 向上，位置以米计。Unity 世界位置转为 `[-x,y,z]`，世界旋转转为 `[x,-y,-z,w]`。手掌用播放器实测的 `palm`，肩带用 `Shoulder`，上臂起点用 `UpperArm`。握持状态、掌垫和局部指姿保留在原生 `*.states.json`。
- `*.digits.json` 的 `frames[t].actors[i].hands.right` 和 `.left` 各 15 槽，按 `order` 的 0.0 到 4.2 排列。拇指至小指依次为 0 至 4，指根至远端依次为 0 至 2。Einar 左手机械手原模型缺无名指骨，3.0 至 3.2 为空，`hands.left.fingers` 省略 ring，其余三手各 15 节实测。指骨位置不代表皮肤接触点。
- `*.world.json` 是 Unity 原生世界坐标和旋转，含骨名、源节点名和局部旋转。`verified.json` 保存原包、测量、导出文件与逐帧状态、骨点、几何的摘要。几何摘要覆盖帧号、四手选取的蒙皮三角形及道具几何，重用原读回器的二进制编码。没有另存整段大网格。

## 复核与实测范围

在此源码目录执行，使用 Windows 与 Python 3.11 以上版本。

```powershell
$project = Join-Path $HOME 'Documents/ZaojingReview/CinePhysics-1213/core/project'
python -B -X utf8 verify.py "$project/anglecapture/run-mocat580"
```

若需重新采集，另备含相同源数据的独立项目运行根，执行 `python -B -X utf8 capture.py --project <运行根> --unity <Unity编辑器的Data目录>`，再将打印的目录传给 `verify.py`。采样脚本会复制私有播放器，当前目录已有采样时会拦截第二份大副本。离线复核无需再启动播放器，既有导出遇到差异会报错。

| 作品 | 来源 | 原审计 | 原几何 | 两次定位 | 状态文件 SHA-256 前 12 位 |
| --- | --- | --- | --- | --- | --- |
| 0 | handle/copy-EfARAE | audit-qw1otwbf | mesh-6a703u4_ | 各 52 帧 | 5930744449ca |
| 1 | handle/copy-f5VPzp | audit-yl7h4_mg | mesh-4z90ptfl | 各 52 帧 | e3c4e80bbba1 |

两件均为 24 fps，逐帧几何摘要一致，完整状态文件与各自原件字节相同。每帧 48 加 51 个骨点，正倒序的世界位置、世界旋转和局部旋转按原生序列化结果逐帧一致。416 组腕、肘、上臂位置和腕、前臂旋转与原生手部记录精确相合。已有导出再次回读通过。在内存中分别改一帧几何摘要、一个骨点位置、一个骨点名和一个已导出腕旋转，四次均拒绝。

私有播放器两件合计耗时 104.79 秒，含加载、采样、几何计算和关闭。整份目录约 955 MB。这里验证了原生重开与定位的一致性，未测实时帧率、镜头表现、工作台撤销或新角度的视觉质量。
