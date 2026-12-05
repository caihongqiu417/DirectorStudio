# 同一场交接换罗盘和杯

打开正式 Windows 客户端，在场内选择一件已经编排了交接的道具。打开道具属性中的「更换道具模型」，从已入场或内置的模型选择，也可以从文件选择 GLB。留在这件道具上，用第 24 帧交接下的「点给方握面」和「点收方握面」分别在新模型表面点一下。拖回开头播放。道具实例编号、两位演员、影片帧率和原有交接区间随工程保存。

这次复拍中 Einar 右手递出道具，Sintel 左手接过。原件取自随包「渡口的罗盘」，替换件取自「自选握点·青釉杯」的 CC0 带把手模型。两位演员来自 Blender Studio 的开放电影，客户端片库保存了改编和署名。给方使用「渡口的罗盘」中的原创肩肘腕动作轨。工程以片库中相同三盏灯照明，两次表演共用同一条时间线。

## 复现

在 DirectorStudio 仓库根目录运行。测试机安装 Unity 6.2，已构建 Windows Player 并保留其 Bee 编译响应文件。Python 需能导入 OpenCV、Pillow 与 NumPy，FFmpeg 可从 PATH 启动。

```powershell
python -X utf8 Tools/Verification/PropRecast/verify.py
```

工程与素材在 `Evidence/PropRecast` 下。将两份 `.director` 放在同一个目录即可共用 `Models` 和 `Motions`，从客户端「打开」任一工程可继续编辑。测试在私有 Player 中调用工作台本身的导入、替换、表面拾取、握面校准、撤销、重做和保存方法。传 `--paired` 时，一次跳到作品帧后，依次给两台摄影机调用普通影片导出的 `FilmExport.Write`。要让另一台或另一版本的正式 Player 用 `--render` 逐个机位重拍四条原片，可执行下列命令。

```powershell
python -X utf8 Tools/Verification/PropRecast/verify.py --films-only --player Build/Windows/DirectorStudio.exe
```

合成影片左列是从头到尾的全身机位，右列是从另一侧观察双方手臂和道具的机位。上行罗盘，下行青釉杯。整段 52 帧、24 fps，第 24 帧交接。每帧的持有人与道具位姿在 `现场读数.json`。其中 `gap` 是运动学交接求值给出的到达误差，单位为米。局部几何范围 `extent` 是可见网格在道具自身坐标的三个方向上的总宽度。

要复查手套、金属指节和露出手指与物体的实际网格，在装有 libigl 2.6.3、SciPy、NumPy 和 Pillow 的 Python 环境运行以下命令。测量沿用已有的四手选区与最终蒙皮导出，逐手保留材质。道具使用运行时实际绘制的局部顶点和三角面，并以该帧实际姿态换算到世界坐标。报告列出相交三角面对数和双向顶点到三角形的最短距离上界，零相交还须结合接触距离和整段表演判断。

```powershell
python -X utf8 Tools/Verification/PropRecast/skin.py
```
