# 旧作品在新版的回放

## 0.2.3 到 0.2.4

《双池步道》《潮岸交锋·海风》《两种骨架的接触》都保留原档，脚掌水平固定字段缺省，镜头侧倾为零。两个独立的 Win64 D3D11 播放器分别安装正式 TGZ，在原作品时钟上正放再倒带。三部作品每个方向分别测 139、79、37 个时刻。跨版本比较的 1,131,950 项演员读数，以及 510 次镜头位置、朝前方向、朝上方向与垂直视场读数，全都相同。每个版本单独比较正放和倒放，565,975 项演员读数也相同。相机朝前和朝上的方向一起测，才能检出绕光轴侧倾的变化。[工程哈希与逐作品误差](../../Examples/Verification/Compatibility-0.2.4.json)

文末的 `verify.py` 同时写出 `samples.csv` 和 `cameras.csv`。将 `python Tools/VerifyGaitCompatibility/cameras.py <旧目录>/cameras.csv --candidate <新目录>/cameras.csv --out cameras.json` 用于镜头比较，去掉 `--candidate` 可比较同一播放器的倒放和正放。位置用米，朝向与视场角用度。该试验检查旧作品中记录到的姿态和镜头，同版电影渲染的材质与像素需另做验收。

## 0.2.1 到 0.2.2

分别将正式发布的 0.2.1 TGZ 与本次 0.2.2 TGZ 安装到全新的 Unity 6000.2.6f2 宿主。在对应的 Win64 D3D11 Player 用 `DirectorWorkbench.OpenProject` 载入三份相同字节的旧档。`Seek` 以影片 24 fps 为时间轴，待 `LateUpdate` 结束后读角色朝向、根位置、脚骨和可见蒙皮，再反向倒回同一批帧。每个可见网格分别读八个固定顶点，另取该网格当下最低的顶点。

| 作品 | 每个方向的不同帧数 | 相同编号的蒙皮顶点跨版本最大差 | 网格最低高度最大差 |
|---|---:|---:|---:|
| 双池步道 | 139 | 0.00084 mm | 0.00053 mm |
| 潮岸交锋-海风 | 79 | 0.00074 mm | 0.00060 mm |
| 两种骨架的接触 | 37 | 0.08530 mm | 0.02515 mm |

新旧版本的演员根位置、根朝向、脚踝与骨盆位置在所有采样帧完全相同。两个版本各自的正向与反向采样也相同。比较包含 1,131,950 项读数。逐点按十微米阈值比较的原始计数在 `same-points.json`，按顶点编号与最低高度划分的数据在 `skin-points.json`。例如第 64 帧护臂电线的两个最低点水平位置相距 1.437 mm，两帧的最低高度只相差约 0.00053 mm。

- [输入版本、旧工程哈希](old-input.json)
- [新版本、输入工程哈希](new-input.json)
- [按顶点编号及最低高度统计](skin-points.json)
- [0.2.1 回放/倒放](old-replay.json) · [0.2.2 回放/倒放](new-replay.json)
- [空宿主](empty-runtime.json) · [另有相机与物体的宿主](existing-runtime.json)

从 `UnityDirectorKit` 目录用同一种 Unity 版本分别运行 `python Tools/VerifyGaitCompatibility/verify.py --archive <发行包.tgz> --unity <Unity.exe> --output <新目录>`。每次记录约 150 MB CSV。用 `python Tools/VerifyGaitCompatibility/compare.py <旧目录>/samples.csv --candidate <新目录>/samples.csv --out comparison.json` 作同一帧的跨版本比较。去掉 `--candidate` 可比较单次回放的正倒序。对十微米以上差异，脚本保留读数并以非零码退出。
