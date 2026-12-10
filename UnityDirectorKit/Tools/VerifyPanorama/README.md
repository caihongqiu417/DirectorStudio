# 给一部作品换天空

在 Windows 工作台的「灯光 → 天空与远景」中，点一张附带的天空，或点「导入自己的全景图」。可使用宽高为 2∶1 的等距柱状 360° EXR、PNG、JPEG。用「水平转向」把天边的亮处转到构图需要的位置；背景曝光加 1 EV，背景的线性亮度乘 2。作品保存原始图像，移走外部文件或换电脑后仍可调整。自带两幅图的署名和原图校验值见[素材说明](ASSETS.md)。

要改变演员身上的光，再点「按天空亮部设主光」。工作台在上半球按相同立体角取样，对高于亮度阈值的方向求加权平均，创建一盏可编辑的方向光。重复点击会更新同一盏。其强度仍由导演设定。这一步能使投影方向与天空协调；漫反射环境光照、镜面反射和多次反弹需由相应的渲染管线求解。全景的远方景物随相机转动，近处需要视差的物体应摆成三维布景。[Unity 相机 Skybox](https://docs.unity3d.com/6000.0/Documentation/Manual/class-Skybox.html) · [Unity 图像解码](https://docs.unity3d.com/6000.2/Documentation/ScriptReference/ImageConversion.LoadImage.html) · [PBRT 环境光积分](https://www.pbr-book.org/4ed/Light_Sources/Infinite_Area_Lights)

从本项目根目录执行 `python Tools/VerifyPanorama/verify.py --unity <Unity.exe> --host <独立测试宿主目录>`。运行 Unity 6000.2.6f2 的 Windows D3D11 Player，先拍已知方位的红色标记，再旋转、减曝光、关天空、换两张不同的真实 EXR，保存后由第二个进程恢复。[测试代码](SkyCheck.cs.txt)
