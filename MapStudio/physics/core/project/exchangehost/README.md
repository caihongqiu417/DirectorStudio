# 正常交接的四手实采

沿用私有测试播放器和已有双人作品。以正常交接的原始包为准，不能复用故意落空版的蒙皮。新采集器只读时间线，每帧在接触求解后读回四手最终蒙皮、实物三角面、掌垫、关节世界位置和旋转、手指材料、物件变换与归属。倒序从末帧回到第一帧复算。所有工程、临时程序集和素材均留在专属本地目录。

本机证据根为 ZaojingReview/CinePhysics-1213/core/project。输入为 git07 里两件 undo 原作，结果为 exchangehost/host-i402lsz1。每件 24 帧每秒，共 52 帧。两次均在第 24 帧切到接手演员，保持 28 帧到片尾。receipt.json 记录工程、几何、腕肘与骨架摘要。每个 mesh.gz 按帧号保存四只手和道具，组顺序与 states.json 每帧 row.hands 对应。世界坐标采用 Unity 米，旋转 XYZW。读取示例见同目录 capture.py 的 verify。

从 MapStudio/physics 执行。第一行只复核封存的结果。第二行要先确认私有克隆当前无人使用、已核对原程序集和输入，才能独占运行。临时目录与输出按本机专用环境设置，失败也恢复克隆。运行依赖原有 CPU 测试环境，未修改共用播放器。

```powershell
python -B core/project/exchangehost/capture.py verify host-i402lsz1
python -B core/project/exchangehost/capture.py sample play-2552dxtt
```

物件归属与几何接近、相交和物理夹持要分别测量。成功切换只说明原编排的归属有效。两件共用同一对演员，尚不能证明可用于其他骨架。参考 [HandoverSim 的交接评测](https://arxiv.org/abs/2205.09747)、[开源模拟环境](https://github.com/NVlabs/handover-sim)、[Maya 预演](https://help.autodesk.com/cloudhelp/2024/ENU/Maya-Animation/files/GUID-1C6EDC8D-DA67-490E-81F1-1205336DEBD9.htm) 和 [Epic 回放调试](https://dev.epicgames.com/documentation/en-us/unreal-engine/animation-rewind-debugger-in-unreal-engine)。
