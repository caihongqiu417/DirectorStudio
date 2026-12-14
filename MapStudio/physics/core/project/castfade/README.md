# 退手时为什么会突然跳动

[上一轮握面试排](../casttrial/) 在持有渐弱时仍会沿指定握面法线做全量分离。手已经绕到物品背面，再向指定一侧找出口，有可能把手推过整个物体。这里只在私有 CPU 播放器临时源码中对照最后一次手腕位移。原读取器与已有修正轨不变，所有作品、时间、机位、持有人和物品位姿沿用同一试排。

- player.py 用交接权重控制最后一次手腕位移。完整抓握仍用原约束。
- bilateral.py 在过渡期沿法线两向分别求退出距离。只要任一侧可自由退出，就不会从背面沿整件道具推过去。两侧都有遮挡时选择较短方向，使用相同的权重。只检查该轴的投影，侧别可能在相邻帧翻转。
- 保留 EX1 轨的作品作为原样回归。两次的四手与道具蒙皮按帧校验均与未改的读取器相同。被测另外两件没有修正轨，试验效果取决于临时播放器。用户工程中没有新增设置。

## 实测

|作品和处理|交接前接方第 24 帧步长|交接后给方第 35 帧步长|全段给方 / 接方最大腕步长|相交帧数 / 帧间段数|
|---|---:|---:|---:|---:|
|伸手与交接，原握面试排|192.07|357.32|357.32 / 192.07|15 / 24|
|按权重|132.52|31.38|86.77 / 132.52|24 / 28|
|较近一侧|28.26|14.53|107.50 / 115.64|23 / 28|
|穿戴与递交，原握面试排|194.22|334.91|334.91 / 194.22|43 / 52|
|按权重|134.19|30.66|93.53 / 134.19|52 / 57|
|较近一侧|29.11|15.00|98.74 / 85.41|52 / 57|

步长单位为毫米，均为作品相邻两帧之间的世界空间距离。目标帧跳动大幅下降，但较近侧版本的最大跳动移到第 25、30 或 31 帧。相交帧数增加，穿戴件帧间未决面片对从 47 增加到 49。两版均作为反例保留。不要将第 24 和 35 帧改善解释为整段达标。后续需提前规划进出路径，同时检查肩肘与腕点。

## 复现

从 MapStudio/physics 运行，$p 为私有 CinePhysics-1213/core/project。只在配置好的 [离线副本](../casttrial/README.md) 顺序重放两轮。临时编译时核对原文件摘要、唯一链接与私有目录，退出后验证播放器程序集恢复。无需改动其他引擎。每个 host 内保留独立编译收据、另存、回拖数据和最终手面。

```powershell
$env:SWIVEL_HOME=$p
$s='core/project/castfade'
$o="$p/castfade"
node --test "$s/fade.test.mjs"
python -B "$s/player.py" verify host-8d4s4ww6
python -B "$s/bilateral.py" verify host-kh1qtqdq
python -B "$s/player.py" build-g3muZp play-2552dxtt
python -B "$s/bilateral.py" build-g3muZp play-2552dxtt
$h="$o/host-8d4s4ww6"
python -B core/project/exchangecheck/run.py $h $o --keys 0 1 2
python -B core/project/casttrial/film.py "$p/castinput/host-vmi2oavz" "$p/castinput/series-b8n580o5/report-9_tjucfo" $h "$o/series-wtwerv34/report-oo3zvdwe" $o
```

按权重的影片在 film-q1toa8ud，复播在 watch-BmO80s。第二次将 $h 与报告换为 host-kh1qtqdq、series-cpxttj8x/report-fi0zrfkd，影片在 film-wzz6vy7a，复播在 watch-102njk。重跑用新输出编号。影片左栏保留最初的作品，表中则以两件补握面后的试排为对照。两批共 12 片，原速 960 帧均已观测。
