# 俯视原图、地面尺寸与作品重开

这里的三张 PNG 都是按像素生成的测量图。在新的 24 米方台里从「地图 → 场景 → 选俯视图」导入。生成后切到「镜头 → 俯视全图」，可从四角测出地面宽度，并检查水池的两个直径。这个用例检查地图比例和定位。动作质量另需近景审片。

Windows 客户端保留了《双池步道》中的一次实际操作。从圈画、键入「圈内变浅滩」到撤销，各步都有同机位截图和存档字段对照。[局部意图的窗口与回执](../../Examples/Verification/MapFootprint/LocalIntent/README.md)

从仓库根目录运行下列命令。工具依赖 Python、Pillow、NumPy 和 OpenCV，Windows 桌面驱动另需 pywin32。

```powershell
python Tools/VerifyMapScale/inputs.py C:/DirectorMapTest/素材
python Tools/VerifyMapScale/measure_saves.py C:/DirectorMapTest/作品/横幅保形.director.json C:/DirectorMapTest/作品/竖幅保形.director.json --output C:/DirectorMapTest/saves.json
python Tools/VerifyMapScale/measure_view.py C:/DirectorMapTest/横幅实拍.png C:/DirectorMapTest/竖幅实拍.png --output C:/DirectorMapTest/window.json
```

| 工作台操作 | 用什么判断 |
|---|---|
| 在独立空场上分别生成横图和竖图 | 两张的长边均为 1024 px，水池的直径都是 192 px。原图长边对应 24 米，所以两个轴都应为 4.50 米。在 64 × 64 地表采样上，这相当于 12 × 12 格。 |
| 打开旧版铺满地图的作品 | 先看原有的椭圆。选「保持原图比例」后生成地形，圆池应恢复等宽高。撤销应恢复旧作品的椭圆。 |
| 在有水池的底图上导入错位双池 | 展开「图幅与标尺」，输入 16 米长边，在舞台点放图心，生成地形。让旧水池落在新图框外，它应仍然可见。 |
| 在原图点两个池心 | 输入 10 米，点「采用标尺」，再确定图心并生成。以原图两心间距和 2∶1 图幅计算，图幅约为 17.89 × 8.94 米。保存作品、退出客户端，在新进程重新打开。展开图幅后能读到原来的 10 米并看到原图上连接两个池心的线。 |
| 点图修一个池沿并在世界中圈树林 | 原图上标成浅滩的部分应落在选中的水池。圈一块树林并应用。打开「画路线」，从俯视小图点一个偏心池，应能在相同的三维位置看到路线端点。 |
| 在作品副本使用「改地形」 | 矩形框选道路一侧的草地，输入「圈内变浅滩」。点「预览修改」，核对目标和面积，再「应用」。先保存，另存一份应用后的文件，返回界面「撤销」后再保存。比较三份工程的地图字段；应只增加一块地表区域，撤销后整个地图与原稿相同。 |
| 通行与演出 | 在「画路线」里打开「试走 · 双向通行检查」，执行「试走所有路线 · 去程与回程」。可分别选择两条回执、归零、录制排演。作品《双池步道》另有一名普通演员，重开直接播放即可看他沿步道走过两个排好的走位点。 |

`measure_view.py` 用实际窗口中的四个舞台角把地面校正为俯视图，再测水色范围。请使用 1360 × 820 原始窗口、默认地面和未另行布光的正上方视角。轮廓平滑、素材颜色、JPEG 编码、相机角度均会影响看得见的水沿。可将项目中的 64 × 64 格子与可见轮廓分开核对。

如需在独立 Windows 桌面复测，先运行 `python Tools/VerifyMapScale/private_window.py serve <Director.exe> <证据目录> <作品目录>`，待窗口启动后从另一个终端运行 `python Tools/VerifyMapScale/private_window.py send <证据目录> '@操作.json'`。动作文件是依次执行的 JSON 数组，例如 `[["click",183,24],["wait",0.4],["snap","地图.png"]]`。驱动通过真实窗口输入、系统选图对话框和客户端保存入口工作。每次运行都应依据实际窗口核对按钮位置。
