# 三个导演作品里的交接试排

用 [原作实采](../castinput/README.md) 对照两种操作。原件、试排和播放器另存的作品分别留档。每次在私有播放器中只修改一个交接条目，实际执行编辑、撤销、重做、另存、重开和正反取样。真实作品均按原来每秒 24 帧播放，影片为全身骨架和最终手部蒙皮的 CPU 重绘。没有改公共播放器。

|作品|整帧检出相交|相邻帧间检出相交|道具位置最大差|试排交接帧腕角，递 / 接|
|---|---:|---:|---:|---:|
|渡口的罗盘 · 给演员换动作|0 → 0|3 → 0|0 毫米|102.8° / 166.1°|
|伸手与交接|34 → 15|35 → 24|20.54 毫米|73.9° / 87.0°|
|领航罗盘 · 穿戴与递交|56 → 43|57 → 52|20.31 毫米|71.7° / 79.4°|

**均未达到成片要求。** 三件作品的持有人和物体朝向、缩放保持一致。第一件只修改非持物手，给方和接方各移动最多 4 毫米，交接帧不写键。前段第 56、59 帧起和后段第 67 帧起的三次帧间穿插消失，交接时仍明显折腕。后两件仅试填缺失的双侧握面方向，手指伸直、手掌外翻，原腕角约 5.5° 和 7.3°，调整后都变差。两件在第 24 帧出现最大位置差，不能当作道具未变。穿戴作品放手后至第 70 帧仍有相交，另有 47 对帧间面片未决。交接持有已结束与手面离开道具需要分别检查。

## 最小调用

```js
import {inputs} from '../castinput/load.mjs'
import {propose} from './index.mjs'
for await (const sample of inputs(privateRoot)) {
  const target = sample.counts.frames.length ? null : await readFit(sample.i)
  const test = await propose(sample, target)
  // test.bytes 只用于隔离回放。比对腕角、掌垫、物体位移与残留交叉后，由导演确认另存。
}
```

path.py 对已标定且整帧没有相交的作品，从实际区间定位未持物手，按时长选取周围帧段并固定两端。使用 [双臂求解](../exchangefit/) 的手面、骨长与线性插值检查。成功时用 [EX1](../exchange/) 记录相对原件的局部修正。只有安装了该读取器的播放器才能重放修正。另一项操作遵循已有两个不同的局部握点，以二者的连线假设相反的接触方向。已有法线、插槽、重合点时拒绝。该假设没有查询真实曲面，在两件作品上仅作为失败对照。参考 [HandoverSim 论文](https://arxiv.org/abs/2205.09747) 和 [开源实现](https://github.com/NVlabs/handover-sim) 分开审查持有、交接和释放，本文的测量针对动画网格。

## 复现与证据

从 MapStudio/physics 运行，$p 指向私有 CinePhysics-1213/core/project。沿用 [取样环境](../castinput/)，签名复核仅需前三行变量、node 测试和 verify。重跑需已有离线独占测试副本、Python、.NET、ffmpeg 和浏览器，输出目录编号随运行替换。load.mjs 中的凭据独立于作品，只对已核实的整套记录有效。

```powershell
$env:SWIVEL_HOME=$p
$s='core/project/casttrial'
$o="$p/casttrial"
node --test "$s/trial.test.mjs"
python -B "$s/player.py" verify host-u5cq_o3x
$a="$p/castinput/host-vmi2oavz"
$b="$p/castinput/series-b8n580o5/report-9_tjucfo"
$c="$o/host-u5cq_o3x"
$d="$o/series-_w0s6fh0/report-qc722mza"
python -B "$s/path.py" $a $b $o 0
node "$s/build.mjs" $p "$o/fit-_ucf05r6"
python -B "$s/player.py" build-g3muZp play-2552dxtt
python -B core/project/exchangecheck/run.py $c $o --keys 0 1 2
python -B "$s/film.py" $a $b $c $d $o
```

casttrial/host-u5cq_o3x 的编号 0、1、2 顺序与表相同。带 -saved 的文件为播放器另存的可编辑作品。film-xfn2_f00 下 front 和 reverse 为同步正反原速对照，watch-tlUxZg/report.json 记录六片共 480 帧，回调无漏帧、解码无丢帧。影片不包含材质光照、布料或成片运镜。
