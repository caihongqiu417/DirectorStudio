# 复测走坡、停步朝向与双脚支撑

在 `UnityDirectorKit` 目录运行以下命令。第一条准备独立 Windows 宿主。第二条编译带靴底测量的普通 Player，打开同一个旧工程，依次拍原版、单开地面调整、再打开停步朝向。每次取 97 帧，同时拍作品摄像机和鞋侧机位。需要 Unity 6000.2.6f2 Windows 构建支持、Python、pywin32、Pillow 和 PATH 中的 FFmpeg。已有地形步态测试宿主可以从第二条开始。[地形步态宿主](../README.md)

```powershell
python Tools/VerifyTerrainGaits/verify.py --host <临时宿主> --editor <Unity.exe>
python Tools/VerifyTerrainGaits/Footing/verify.py --host <同一临时宿主> --editor <Unity.exe> --frames
```

结果在宿主的 `Out/Footing`。可再打开的作品是 `坡道落脚排演.director.json`。`result.json` 保存 Einar 两脚的实际蒙皮最低点、靴跟和前掌的世界位置、当帧权重、骨长、骨盆与膝踝的位置。`measurements.csv` 有 582 行。计算脚本复用旧诊断的 84 个疑似支撑脚帧，另列本版标定的支撑帧，便于分辨两种取样。水平位移以同一只脚、同一标点连续两帧的世界 X/Z 差计算。每只鞋最低的顶点可以在脚掌滚动时改变。[旧版逐帧对照](../../../Examples/Verification/TerrainGait/Soles/README.md) · [蒙皮采集](FootAdaptProbe.cs.txt) · [数值核对](assess.py)

探针还会保存并重开作品，倒序求姿态，试作者抬高 0.40 m、绝对高度、撤掉支撑以及导演给手脚的显式接触。第二个场景把骑士放在单独的可倾斜碰撞板上，翻转斜板、移除碰撞体后重测。最后令演员先原地停一秒、走一段、再停下，并指定看另一名演员。需要快速只复测数值时可省略 `--frames`。重放该宿主已编译的测试 Player 可增加 `--skip-build`。[可打开的工程、实拍及回执](../../../Examples/Verification/Footing/README.md)
