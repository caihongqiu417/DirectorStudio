# 演员从原走位推到新道具

本机打开 `~/Documents/ZaojingReview/CinePhysics-1213/core/studio/director04.html`，选最后两条承重排练。直接点“计算预览”，看第 26 帧前后。放弃后将 Z 改成 85 厘米，再看同一段。确认后另存导演作品，原始动作、走位、地面和附件保留。道具在编辑器中有独立的逐帧运动轨。撤销也需要确认，回到起点时导出原包字节。

## 接线

先用 [sample.py](sample.py) 在独立 CPU Player 采集每一帧的骨点、地面和待测道具局部网格边界。脚本接受任意输入文件路径，使用当前工程的本机播放器和编译器。它只在测量用副本中添加一个标准尺寸的样件。源文件保持只读。

```js
import {contactTake} from './core/project/contact/prepare.mjs'
import {choices, choose} from './core/project/model.mjs'
import {createSession, createTake} from './index.mjs'
import {bake} from './core/studio/bake.mjs'
import {savePackage} from './core/project/browser.mjs'

export async function trial(measurement, offsetMetres, confirmPreview) {
  const original = await contactTake(measurement)
  const edit = {...choices(original)[0], value: offsetMetres}
  const session = createSession(original)
  const candidate = session.propose(choose(original, edit))
  const render = p => bake(createTake(p), undefined, p)
  const preview = render(candidate.project)
  if (!await confirmPreview(render(original), preview)) return
  return savePackage(session.approve(candidate.id), preview)
}
```

`measurement` 包含原始包 bytes、采样时包摘要 signature、file、关节数据 data、测得的静态道具局部边界 measured、宿主资产编号 asset、显示名 name 和新编号 id。可给定质量 mass（千克）、摩擦系数 friction、XYZ 缩放 scale、关节球半径 radii（米）、参考演员 actor 和帧号 at。摆放中心默认取演员走到全段 64% 时骨盆在地面的投影，也能传入 location。位置采用右手系，Y 向上，米。X、Z 偏移量以初次摆放位置为基准。碰撞时刻由 240 Hz 求解决定。道具运动起点按模型中心与实际原点的差值还原。另存后重新打开时核对每个附件并重算运动。

## 复拍

在 `MapStudio/physics` 执行。以下各次命令中的输入和输出目录代号由调用方替换为前一条命令打印的新目录。

```powershell
node --test core/project/contact/contact.test.mjs
python -B core/project/contact/sample.py --measure-asset Crate 原作品一.directorpack 原作品二.directorpack
node core/project/contact/run.mjs 采样目录
python -B core/project/contact/sample.py 输出目录/0-on.directorpack 输出目录/0-off.directorpack 输出目录/1-on.directorpack 输出目录/1-off.directorpack
node core/project/contact/verify.mjs 采样目录 输出目录 回读目录
node core/studio/check-ensemble.mjs 七镜头页面.html 输出目录 新验收目录 --contact --video
```

七镜头页面在[上一版五镜头](../README.md)的构建参数末尾追加 `0.original.take.json`、`1.original.take.json`。页面没有服务依赖。单元测试使用新建的 30 fps 内存作品，覆盖移开道具、模型原点偏移、坏版本、非静止地面、边界和旋转盒测距。

## 本机结果

证据根为 `~/Documents/ZaojingReview/CinePhysics-1213/core/project/contact/`。两段作品各 72 帧、24 fps，地面顶面高 35 毫米，道具质量 0.75 千克，均匀缩放 0.32。分别在 `sample-wjp0s1x0` 采集、`replay-Xq62VW` 求解和另存、`sample-2cvtdrig/verify.json` 回读。浏览器对照在 `review02`，每份下载都与命令行输出逐字节相同。两次撤销导出均与对应原作品一致。

| 作品 | 原走位首次碰物 | 接触帧数 | 道具原点首尾距离 | 脚尖球进入包围盒的最大值 |
| --- | --- | --- | --- | --- |
| Einar | 26 | 9 | 2.000 米 | 第 62 帧 2.91 毫米 |
| Sintel | 26 | 3 | 1.581 米 | 第 51 帧 1.21 毫米 |
| 分别沿 Z 移开 85 厘米 | 无 | 0 | 各 0.042 毫米 | 0 |

四包共 288 帧，播放器逐帧正反向一致。原演员骨点和原地面完全一致。道具位置最大误差 0.000091 毫米，朝向最大误差 0.0000042°。播放使用真实引擎代码，工作台画面为骨架和包围盒。脚尖、脚、小腿、手的有限质量碰撞球跟随原动画，超过 1 毫米的动画球重叠在时间线上提示复核。球与盒面的距离不代表最终蒙皮穿透深度。

只支持一块轴对齐的静止地面和一个新增的盒形道具。只把物体反应写入原生副本，演员没有反向受力改姿势。没有连续蒙皮扫掠、移出台面后的场外支撑，也没有通用家具形状推断。手臂缓出和复杂地形另有各自的验证流程。
