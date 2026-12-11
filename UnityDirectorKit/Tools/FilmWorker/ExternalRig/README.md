# 用外部四足骨架复测电影组件

模型采用本地保存的 Khronos Fox。PixelMannen 制作原模型，采用 CC0 1.0。tomkranis 制作骨架与动画，AsoboStudio 和 scurest 转换为 glTF，均采用 CC BY 4.0。原始 GLB 有 24 个关节和 Survey、Walk、Run 三个片段。复测使用 Blender 导入、转 FBX 并提取原贴图，在独立测试构建中将这三段分别挂到 Idle、Walk 和 Run。源 SHA-256 为 `d97044e701822bac5a62696459b27d7b375aada5de8574ed4362edbba94771f7`。[模型、作者与授权](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/Fox) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)

在 UnityDirectorKit 源码目录运行以下命令。需要 Unity 6000.2.6f2 Windows 构建模块、Blender 5、Python（NumPy 和 Pillow）以及可运行 Film 的 DXR 显卡。`--work` 是可复用的测试构建缓存，`--out` 选择新的测试输出目录。`--stock` 指向正式发布的 Film，用同一份作品复查外观缺失时的提示。

```powershell
python Tools/FilmWorker/ExternalRig/verify_fox.py --unity C:/Unity/Editor/Unity.exe --blender C:/Blender/blender.exe --glb C:/Art/Fox.glb --work C:/FilmTest/Build --out C:/FilmTest/Fox01 --stock C:/Director/Film/DirectorFilm.exe
```

测试脚本复用电影组件的 `build.py --content` 和 `verify.py`。工程采用原坡道示例的走位、地形、灯光和镜头，演员换为 `khronos-fox-v1`，关闭人形鞋底修正。三个独立 Windows 渲染进程分别打开保存的同一工程。每次在电影相机提交实际绘制时，从演员的 SkinnedMeshRenderer 烘出当前姿态全部顶点并转换到演员的局部米制坐标。以每一百个顶点中的一个作为锚，比较它与各顶点的距离，可以排除整只狐狸平移或旋转引起的变化。各次渲染回执、顶点、原帧保存在独立的 `take-帧号/frames`，汇总在 `verification.json`。探针和美术输入只进入这个测试构建。
