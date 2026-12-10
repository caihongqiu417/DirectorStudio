# 鞋底与地面的距离

《两种骨架的接触》的第 18 帧是 0.75 秒。两个演员的走位高度都是零。画面中的骑士看起来像站在阴影上方。把相机调到水平，单独绘制鞋面的轮廓，并在同一 X/Z 对地面碰撞体发射垂直射线，骑士左右鞋底最低可见像素分别都在地上 0.42 毫米。本机位每像素对应 1.17 毫米。该帧两个网格的最低点分别是 −2.09、−2.20 毫米；图像里的阴影距离不能用来量脚离地高度。[原工程](../../Examples/TwoRigContact.director.json) · [水平机位与鞋面轮廓](../../Examples/Verification/FootSide.png)

同一机位证实 Einar 的靴底穿过地面。独立待机检查取 49 帧，每帧在左右鞋里取较低一只，得到中位 −25.71 毫米。外观资源中的 `groundOffsetMeters` 将这副衣鞋整体上移 0.026 米，校准后中位为 +0.29 毫米，范围为 −1.39 至 +1.07 毫米。工作台按作品数据摆演员的根节点，模型接地校准只在创建外观时做一次。所有作者高度逐帧一致，显式抬升 0.45 米时，两双鞋保持相同的抬升量。骑士沿用零偏移。[外观参数](../../Packages/com.cinematic.director/Runtime/Cast/CastAppearance.cs) · [Einar 的校准值](../../Packages/com.cinematic.director/Runtime/Resources/DirectorCastProfiles/Einar.asset) · [按作品和动作分组的测量](../../Examples/Verification/foot-summary.json)

同一模型用另一段动作时，鞋底仍会穿过地面。在 3 秒、3.6 米的平地行走中，校准后 Einar 的最低点到 −52.4 毫米，骑士到 −75.0 毫米。静止接地校准保留了这些相位差，步态接触需要另外检查原动作的脚掌支撑和鞋型。本次量的是网格与可见轮廓。肌肤、布料着地的形变未在这两套作品中模拟。[修改前 796 个鞋面样本](../../Examples/Verification/foot-before.json) · [修改后 796 个鞋面样本](../../Examples/Verification/foot-after.json)

复测在同一保存工程、同一画幅与镜头下切换外观校准，录制 73 帧的连续双画面对照，左边原外观，右边校准后。两次采样均使用 39 毫米镜头、方位 90°、俯角 8°、距离 4.9 米。原片和本次基线在第 18 帧的 RGB8 通道平均绝对差各约 1 级。为排除透视错觉，另以独立水平正交相机测鞋底。水平截图上的绿虚线来自该处碰撞地面高度。[24 fps 完整对照](../../Examples/Verification/FootSupport.mp4) · [原速播放回执](../../Examples/Verification/foot-playback.json)

复现命令从仓库根目录执行，临时导入和原始序列均写入所选宿主。Player 中 `SoleProbe.Take` 用 `BakeMesh` 采当前鞋面，`MapWorkbench.TryAt` 查询最低点的实际地面；`RenderFoot` 则用只显示该鞋面的实际 GPU 渲染复核。三个测试场地都是平地。[测量程序](SoleProbe.cs.txt) · [Unity BakeMesh](https://docs.unity3d.com/6000.0/Documentation/ScriptReference/SkinnedMeshRenderer.BakeMesh.html)

```powershell
python Tools/VerifyFootSupport/verify.py --unity <Unity.exe> --project "Examples/TwoRigContact.director.json"
```
