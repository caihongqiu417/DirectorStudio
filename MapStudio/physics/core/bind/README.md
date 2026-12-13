# 从场景和演员轨生成镜头

[bindTake](./index.mjs) 接收编译好的 `cine/scene@1` 和按作品帧率采样的关节轨，返回 `{take, diagnostics}`。每次调用都生成独立的 `cine/take@1`。宿主先预演，确认后再用 `createSession.approve` 接受改动。函数本身不写文件，不修改动作、地图和编辑层。

## 接入

以下示例使用 [SDK](../../index.mjs) 和本目录相对路径。传入已加载场景、BVH 文本和现场量得的地面高度。镜头 JSON 可从磁盘重读后直接计算。渲染器按 `geometry` 摘要另取原始网格。完整的换位、撤销和重新读取在 [run.mjs](./run.mjs)。

```js
import {actors,createTake} from '../../index.mjs'
import {bindTake} from './index.mjs'

function preview(scene,bvh,floor){
  const clip=actors.readBVH(bvh,scene.fps)
  const {take,diagnostics}=bindTake({
    scene,floor,tracks:[{id:'lead',...clip,offset:[0,0,0],yaw:0}]
  })
  const timeline=createTake(JSON.parse(JSON.stringify(take)))
  try { return {take,diagnostics,first:timeline.at(0)} }
  finally { timeline.dispose() }
}
```

所有编号用稳定字符串。位置为右手系世界坐标，Y 向上，单位为米，旋转四元数顺序为 xyzw。名称、题材、文件名和示例坐标都不参与通用匹配。

| 参数 | 含义 |
| --- | --- |
| `scene`、`layer` | 可省略场景从空工程开始。可传入同一版本的 `scene.makeLayer` 结果。取样所需的轨道、锚点、碰撞代理和几何摘要随镜头保存。网格数据与源文件路径留在宿主。 |
| `tracks` | 每位演员传一次 `{id,samples,fps,rotations?,rig?,offset?,yaw?,footLoad?,proxies?}`。`samples[tick]` 是关节名到三维位置的映射。先绕世界 Y 轴转 `yaw` 弧度再平移 `offset`。每只脚的估计载荷 `footLoad` 用牛。 |
| `length`、`fps`、`floor` | 默认取第一条轨的长度和场景帧率。轨道需等长同频，事先裁剪并重采样。空场景默认地面为 0 米。已有物件时未填高度会保留脚部原动作。可传 `null` 关闭地面适配。 |
| `bindings` | 形如 `[{id,position,rotation,mode:'dynamic',mass:2}]`。位置、旋转、接管方式、质量均可选。质量为千克。锁定物体或已有导演运动轨道会保留原始姿态。物件默认静止或沿轨道运动，显式接管动态物件才会受重力。 |
| `supports`、`proxy` | 单条物件绑定可填 `supports:['hand','seat','back']` 的子集，多个盒子时指定从 0 起的 `proxy`。预置支撑语义和与盒顶高度一致的朝上支撑锚点可参与匹配。普通顶面默认只作为手部候选。传 `supports:[]` 排除此物。 |
| `surfaces` | 独立环境数组，例如 `[{id:'a',kind:'grass',bounds:[-2,-2,2,2],cell:.05,y:0}]`。也可在单条物件绑定填 `surface:{kind:'water',bounds:[-2,-2,2,2],depth:.5}`。边界顺序为 X 最小、Z 最小、X 最大、Z 最大。独立区域同编号时优先。 |
| `auto` | 默认为真，按场景语义推断手部支撑、坐靠候选和 water、grass、soil 区域。设为假时只使用明确指定的支撑与区域。关节检测仍会运行。 |
| `grabs` | 可填 `[{actor:'lead',joint:'RightHand',body:'item',start:0,end:12}]`。帧号从 0 起。要求对应的球形关节代理与动态物件。刚体系统按实际间距判断抓住或抓空。 |

[演员模块](../../actors/README.md) 先分析走位后的脚、手、坐靠接触区间。默认给头、躯干、左右手、脚、前臂和小腿生成十个刚体代理。可用演员自己的 `proxies:[{joint:'RightHand',radius:.035}]` 替换默认集合，加 `end` 生成胶囊。球形关节自动生成环境探针，脚带对应脚尖。单个盒形动态物件使用盒心内切球，球体沿用实际半径。

`diagnostics` 按 `code`、`id` 和中文 `message` 标明缺失的关节、碰撞体、质量、区域、原始交互及跳过原因。编号重复、输入帧率不符、无效坐标或过期编辑层直接报错。静态偏心盒通过独立支撑编号保存真实中心，`take.systems.actors.surfaces[].sourceBody` 指回原始编号。移动偏心支撑、复合物体的浮力分配、坡面脚底和变形碰撞仍需另配。自动水平矩形会忽略孔洞，超大网格需另给局部边界。此处不推断抓取意图、交接、手指握姿、布料或机械关节。

## 复测

使用已具备物理 SDK 依赖的仓库，从根目录执行。录片另需 Python、Pillow、微软雅黑和带 libx264 的 ffmpeg。只在 C 盘专属输出目录产生镜头和记录。

```powershell
$env:ZAOJING_REVIEW = 'C:/Users/26349/Documents/ZaojingReview'
$root = "$env:ZAOJING_REVIEW/CinePhysics-1213/core/bind"
New-Item -ItemType Directory -Force -Path $root | Out-Null
$env:TEMP = $env:TMP = $root
node --test --test-concurrency=1 MapStudio/physics/core/bind/bind.test.mjs
node MapStudio/physics/core/bind/run.mjs
if ($LASTEXITCODE) { throw '复测失败' }
$out = (Get-ChildItem $root -Directory -Filter 'run-*' | Sort-Object CreationTime -Descending | Select-Object -First 1).FullName
python -B MapStudio/physics/core/bind/review.py "$out"
```

本机实测目录为 `C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/bind/run-NPx4Fh/`。看 `walk.mp4` 和 `f007.png`。片长 2 秒，24 帧每秒，完整解码 48 帧。上方显示关节和箱心，下方按真实姿态显示脚迹和箱体代理的俯视轮廓。此为缓存数据的诊断画面，未验证演员蒙皮和引擎实时帧率。首版 `compare.mp4` 的侧视框会遮住腿，复核以 `walk.mp4` 为准。

- Node 24.13.0 下 [6 项测试](./bind.test.mjs) 通过，含同演员双手、两位演员、换名、换位、抓空、角度、缺项和审批撤销。输出见 `node-test.txt`。
- `empty.director` 为空工程。造境输入为 `dock-shift01/dressed.zaojing` 和 `engines/dock-v2/exchange`。动作取仓库 `Assets/StreamingAssets/Locomotion/82_08.bvh` 第 1080 至 1315 源帧，120 Hz 每 5 帧取一次。脚跟、脚尖半径按该段设为 45、20 毫米，每脚载荷取 300 牛。三段脚部支撑为左脚 0 至 8、右脚 16 至 28、左脚 31 至 44 帧。
- 空工程试算草地和土壤，最大弯曲 281.55 毫米、最大压痕 20.31 毫米。浅滩用地形和水面网格量得中心水深 64.38 毫米，4 米见方的局部平面代替坡底。场景保留 16 个物件，10 个关节代理和 6 个环境探针，缺少道路碰撞体时报告诊断。箱子在第 7 帧入水，波峰最大 18.11 毫米。
- 演员沿 Z 轴移开 3 米后离开局部水面区域，只剩箱子入水。区域外的真实水面没有求解。撤销后 48 帧摘要与原版相同。四版分别从磁盘加载并回拖核对 21、0、37、7、47 帧。完整结果见 `report.json`、`empty/dock/moved/undo` 各自的 `*.take.json` 和 `*.frames.json`。工程文件、场景初始采样和原动作摘要复核一致。
