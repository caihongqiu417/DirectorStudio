# 视口摆手腕的正式窗口复测

正式窗口验收使用 24 fps 的独立工程，在第 24 帧移动从外部导入的 Sakurada Fumiriya 的右手。演员使用原始 VRM 的肩、肘、腕映射。源文件的 SHA-256 可对照 `Evidence/Wrist/正式窗口验收.json`。[模型作者与许可](https://vroid.pixiv.help/hc/en-us/articles/360014788554-Sakurada-Fumiriya)

## 在 Windows Player 重演操作

从项目根目录运行下列命令。将输入文件路径换成模型原件，工程目录可以自行指定。启动后将时间线停在第 24 帧。

```powershell
python -X utf8 Tools/Verification/Wrist/fixture.py C:/Temp/DirectorLipSync/original.glb C:/Temp/WristReplay/source
& ./Build/Windows/DirectorStudio.exe 'C:/Temp/WristReplay/source/摆腕校对.director' -screen-width 1440 -screen-height 900 -screen-fullscreen 0
```

1. 选中演员，打开「姿势 → 在视口拖动手脚」，选择右手。拖动视口中的腕点，再点「近 5 厘米」和「肘弯 +15°」。正式窗口客户区 1440 × 900 时，测试把腕点从 (500,253) 拖到 (594,199)。界面显示解算后腕点离标记的距离，精度为 0.1 厘米。
2. 确认写入，保存工程。峰值在第 24 帧，关键姿势从第 20 帧起，淡入 4 帧、保持 1 帧、淡出 4 帧。打开关键姿势可分别调整右上臂和右前臂。撤销并保存、重做并保存分别应有 0、1 个姿势。
3. 撤销后再次进入，从同一腕点向左上拖到 (323,151)。该测试机位显示差 63.3 厘米，界面没有写入按钮。退出预览再保存，工程应仍有 0 个姿势。
4. 打开已保存的有效定姿工程。先看第 24 帧，再移到 40 并倒回 24，分别记录实际画面。若当前右手有一条有效的桌面接触，在接触帧再次打开工具，右手显示接触提示，切换到左手可以正常编辑。复查用的接触工程在 `Evidence/Wrist/测量输入/source`，和相同的 `Models` 目录放在一起即可打开。

`window.py` 向指定进程的客户区发送鼠标消息。它使用 Pillow 和 pywin32，调用例为 `python Tools/Verification/Wrist/window.py 进程号 drag 500 253 594 199`。窗口尺寸和机位变化时，请按屏幕上实际的腕点定位。

## 独立复算保存结果和像素差

`Evidence/Wrist/测量输入` 保留四份真实保存快照及同一模型的撤销、重开、倒拖、包络外截图。复算需要原始模型进行哈希校对。完成后 `measure.py` 会逐项断言快照里的关节与包络，比较截图指定区域并写验收 JSON。腕点距离和接触状态由人工读取正式窗口，五张原始截图可直接复核。

```powershell
python -X utf8 Tools/Verification/Wrist/fixture.py C:/Temp/DirectorLipSync/original.glb Evidence/Wrist/测量输入/source
python -X utf8 Tools/Verification/Wrist/measure.py Evidence/Wrist/测量输入
```

目标只在关键姿势的峰值帧求解。其他帧仍由基础动作和姿势包络合成。持续贴在运动道具上的手使用工程已有的接触轨。


## 手与脚共用的视口操作

打开「演员 → 姿势 → 在视口拖动手脚」。可抓取任一方框切换到对应手腕或脚踝。在画面中拖动决定水平方向和高度，「近 5 厘米」「远 5 厘米」沿镜头前后移动。右侧显示实际腕或踝点的误差，当前姿势可达时点击「写入当前帧姿势」。膝弯、肘弯沿原动作的平面，亦可用 ±15° 按钮调整。脚踝同时保存鞋底朝向补偿。保存的是普通关节转角，可在「姿势」调整时间和权重，单步撤销整次定姿。

独立 Windows Player 的 1280×800 窗口在「边走边举手」工程第 29 帧，从右手选择状态直接把另一侧脚踝从 (644,472) 拖到 (638,452)。确认并保存后工程增加左大腿、小腿、脚踝三项局部角度。点一次撤销再保存，工程的姿势列表恢复为空。实拍见 `Evidence/LimbIK/drag-ankle.png`。

从仓库根目录运行以下命令，可重复测试内置骑士、Sakurada 及手工映射的外部 CesiumMan GLB 共 12 个末端。检查目标误差、两段骨长、骨盆位置、脚的朝向、膝肘弯曲方向，以及保存重开、倒拖、撤销和重做。该验证使用平地摄影棚。[CesiumMan 模型和许可](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/CesiumMan)

```powershell
python -X utf8 Tools/Verification/Wrist/verify_limbs.py Build/Windows/DirectorStudio.exe Evidence/ExternalCast/CesiumMan.glb Evidence/LimbIK
```
