# 把推箱诊断副本送进导演播放器

输入是同一造境山道的原版、侧移版与摆脚版。三版都还有穿插，保持 previewOnly，禁止自动替换成片。仅在独立测试机里生成临时试拍、导入表面轨、调用撤销和重做、另存、重开、倒序回看。修改走位使表面记录失效，撤回修改后恢复。未写入原件。

## 打开实测

本机证据根目录为用户文档下的 `ZaojingReview/CinePhysics-1213/core`。

- `grade/recoupleview/reel-sqehq9j8/review.html` 为三版本三机位对照，提供三份可重新求解的 .take.json 链接。保留文件相对位置。页面用等时基的离线重建。浏览器实测在 `project/recouplehost/build-KCVyOh/browser-LabxyI/report.json`。原速 24 fps、15.5 秒，共 372 帧，收到全部回调，无迟帧或丢帧。F72 全身、近景、背面来回切换，上一帧和下一帧均正确。
- `project/recouplehost/native-72cu67mb` 为独立 CPU Unity 播放器重开后的最终 .directorpack、逐帧实际蒙皮、七块表面和操作结果。依次打开 `0-before.directorpack`、`1-after.directorpack`、`2-after.directorpack`。保留动作、箱体和场景表面轨。工作台重算要使用对应 .take.json。build 目录中的输入包还没有装入逐帧表面。
- `check.json` 按同一机位核对每个道具、演员蒙皮与骨架。三份作品均 124 帧、24 fps，前进和倒序回读的顶点差为 0。实际演员顶点与导出骨架重建的顶点最大差 0.00239 mm，箱心与原求解轨最大差 0.000062 mm。播放器表面相对 SDK 的最大差为布 0.00842 mm，水 0.02060 mm。测试机使用无图形设备模式，无最终材质画面或实时帧率结论。
- `effects.json` 将相对首帧的运动与相对原版同一时刻的变化分开。布条自身移动最多 17.480 mm，三版完全相同。这段走位没有改变布条。水面相对原版的同帧差异最大为侧移版 16.404 mm、摆脚版 16.464 mm。

|版本|箱心水平净移动 mm|对应受力部位的分离子步|192 Hz 最深穿箱 mm|
|---|---|---|---|
|原版|607.392|11 / 168|134.195|
|侧移|563.235|0 / 27|13.095|
|摆脚|399.405|0 / 26|9.119|

分离子步指该次冲量对应的鞋面或小腿在子步两端都离箱。192 Hz 数据来自 [整面复核](../recouplecheck/README.md)，播放器只实采 24 fps。原版在首次腿部接触前箱子已经在坡上移动约 36 mm。两种修改把连续受力从 17 帧缩短为 4 帧，仍有大腿近髋处的交线。反向走位另测后仍穿箱 128.080 mm，未作为成片或合格副本。

## 复现

在 MapStudio/physics 中使用已有的工作台依赖和 [地形原生采集](../terrain/README.md) 的独立播放器。Python 3.14、NumPy、SciPy 和私有编译工具均沿用原测试环境。工作区外预留至少 350 MB。采集期间独占该私有播放器，进入前校验程序集，退出时恢复。仅验证旧证据时执行前两条检查即可。

```powershell
$core="$HOME/Documents/ZaojingReview/CinePhysics-1213/core"
$env:TEMP=$env:TMP=$env:MAP_DIST="$core/tmp"
$p='core/project/recouplehost'
$reel="$core/grade/recoupleview/reel-sqehq9j8"
node core/grade/recoupleview/verify.mjs $reel
python -B "$p/effects.py" native-72cu67mb
node "$p/prepare.mjs" $core run-i7vPAD compare-oeygyki5 swing-gpfhTl audit-ykcdk3gx --rehearsal
# 下面使用已生成的输入目录。复测新导出时替换为刚打印的目录名。
$build='build-KCVyOh'
node "$p/review.mjs" $reel "$core/project/recouplehost/$build"
python -B "$p/replay.py" $build play-2552dxtt
```

业务接线调用 [recouple](../../grade/recouple/README.md) 和 [exportScene](../terrain/scene.mjs)。测试夹具的版本名和目录只负责寻找输入。核对输入签名、重算骨点、逐件审查受力部位、绑定同一机位和鞋型后再导出。重放时先核对原输入和测量摘要，加载预览、导入表面、在另存副本中重新取样。不要把诊断标记当作导演批准。
