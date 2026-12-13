# 四手交接的离线修正与回放

工作目录为 [本机实验目录](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/grasp/skin/)。只向该目录写样本、编译产物、缓存和回放。没有接入编辑器、自动提交镜头或修改原工程。主线仍负责接管判定及动力学，输入为 [主线交接](../../core/handoff/README.md) 与 [2 毫米局部避让](../../core/handoff/CONTACT.md) 的既有结果。

## 先看整段

- [原工程的全身镜头与反打](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/grasp/review-24fps.mp4) 保留原表演。新姿势有 [固定全身范围的肩肘腕对照](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/grasp/skin/swept/arms-24fps.mp4)，从左至右为关掉交接、原版、第三版。显示实测骨点连线，髋到脚省略膝关节，接方关掉交接后几乎静止。这里的源表演来自工程关掉约束，不能当成独立原动捕。
- [同机位正反面原速](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/grasp/skin/swept/review-24fps.mp4) 依次显示原版、第二版、第三版。手部画面用 CPU 深度缓冲绘制选区的全部三角面，焦点与两排投影跟随主线复核的原道具，比例相同。腕掌选区较暗，露出的手指较亮。手离开特写时仍计入测量。[接触段半速](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/grasp/skin/swept/contact-half.mp4) 重复原帧。
- [换位和落空](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/grasp/skin/swept/changes-24fps.mp4) 的中列将四手和道具一起做 X 镜像，再平移 (0.375, 0, −0.25) 米，重新量几何。右列保留演员轨迹，单独代入主线 Z 加 0.20 米的落空轨道，未把它当成避让。镜像是空间变换，未重新选角。落空是几何反事实，持有状态来自主线。
- [反向回读](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/grasp/skin/swept/reverse-24fps.mp4) 的右列由独立 Player 从 F51 到 F0 重采。左两列倒放正序缓存以对齐帧号。检验跳转可重复性，没有求反向动力学或互换递接角色。
- [第一版反例与分指版](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/grasp/skin/review-24fps.mp4) 保留淘汰过程。所有原速片按每秒 24 帧，先罗盘后青釉杯，各 52 帧，1280×720。原版均指主线 2 毫米方案与未额外修改的演员。新视频为 CPU 复核视图，未启动图形设备，没有成片材质、完整角色蒙皮或 RenderDoc 深度验证。

## 可编辑的接线

[第三版编辑轨](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/grasp/skin/swept/project.json) 引用两个归档镜头，配合 [只读输入的本机副本](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/grasp/skin/inputs/)、[主线刚体轨迹](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/handoff/run-4rCokN/) 和 [原修正量](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/handoff/solve-is8bedda/) 使用。保留 [第二版](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/grasp/skin/final/project.json)、[整手凸包版](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/grasp/skin/first/project.json) 和 [撤销版](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/grasp/skin/undo/project.json)。这是独立预览用的叠加轨，不能单独作为 .director 打开。

- takes[].keys[] 按 tick 和 hand 定位。wrist 是右手系 Y 向上世界米坐标，rotation 为 xyzw 世界四元数。swivelDeg 是相对每帧原有臂弯平面的旋转修正，单位度。原平面本身会翻转，切勿直接跨帧插值这个修正数。删除一条恢复对应原帧，清空 keys 恢复整个原轨。settings 保存生成时参数，重放时只读关键帧。修改副本后将路径作为 plan.py 的第二个参数传入，另取字母数字标签，依次运行 capture.py 和 audit.py。
- 复用存档 TwoBoneIK 求肩、肘，设置腕世界旋转，手指继承原动画的局部姿势。由 Unity 再执行 BakeMesh。当前没有独立改写指节卷曲或指尖贴合，也没有把手套顶点平移当成骨架输出。后续接引擎时，在演员原动画求完、蒙皮提交前按骨架重求手臂，再以求出的表面复查。道具轨迹独立读取，不能再给道具叠加位移。
- [plan.py](plan.py) 以握点外法线、物件局部方向和臂展为依据。将整张面按三个顶点的主导骨编号中位数分组，逐组搜索分离平面。只让非持有一侧的腕点绕行，在肩坐标中优化速度和加速度。臂长约束来自当帧骨点。以肘圆选弯曲方向，降低腕弯、上臂和腕相对前臂的旋转差及二阶变化。弯腕 60° 是软惩罚起点。分离裕量 0.65 毫米，平滑时间 0.081 秒。接手后保留接方表演，递出者持有时锁住腕点、允许肘面改变。
- [sweep.py](sweep.py) 读取第二版插值检查。仅对确有自由手擦碰、持有人不变的区间，要求同一组分离平面在两个端点都成立。增加 1.2 毫米规划裕量和道具旋转的弦偏差上界。用 0.067 秒平滑修正，再求肩肘并回到 Player 复测。所有帧维持原修正量、原旋转和原交接时刻。没有按道具名或帧号选择绕行方向。
- [Distance.cs](Distance.cs) 用双精度包围盒树、面内投影、边穿面和边边距离量每一对表面的间隙，按材质保留相交面对数。计数不能换算成穿透深度。筛面遵照存档，三个顶点各自的手骨总权重均至少 0.5。掌垫为三个顶点都标作掌腕的三角面，到握点另求最近距离。手套和露指都参与，袖口、其余前臂、躯干及同手自交未纳入。手套选区是开放面，未做封闭实体包含判定。
- [Between.cs](Between.cs) 在每个作品间隔加测 1/4、1/2、3/4。物件平移线性、旋转球插。世界读数用已烘焙顶点线性插值。另一组只在持有人前后相同时让持有手在物件局部插值，再带回世界空间。两种都没有重建分数帧上的真实动画混合，不能替代连续碰撞检测。
- [逐帧数据](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/grasp/skin/swept/) 的 0-audit.json 为罗盘，1-audit.json 为青釉杯。四只手编号见 summary.order，4 为道具。pairs 记录十组距离、最近材质、相交对数。arms 里 bend 是肘到腕与腕到中指根的夹角。world、relative、arm 是世界腕转、相对前臂的腕转和世界上臂转角的相邻帧最短旋转角，单位度。travelMm 为腕位移。帧号从 0 起。

## 复现

在仓库根目录 PowerShell 运行。需要已有 Build/Windows、Git 历史 915b2e9、Evidence/PropRecastVerified、主线两份 run 与 solve、上轮 baseline.json、Unity 6.2 安装内的 .NET，以及本机 NumPy、SciPy、Pillow、微软雅黑和 FFmpeg。实验留在私有目录。以下命令重建同名派生产物，手改的工程请另存副本。可跳过生成步骤直接从现有缓存运行 metrics.py。

```powershell
$g = "MapStudio/physics/grasp/skin"
$out = "$HOME/Documents/ZaojingReview/CinePhysics-1213/grasp/skin"
New-Item -ItemType Directory -Force -Path $out | Out-Null
$env:TEMP = $env:TMP = $env:MAP_DIST = $env:DOTNET_CLI_HOME = $out
$env:CUDA_VISIBLE_DEVICES = "-1"
$env:PYTHONDONTWRITEBYTECODE = $env:DOTNET_PROCESSOR_COUNT = "1"
$env:OMP_NUM_THREADS = $env:OPENBLAS_NUM_THREADS = $env:MKL_NUM_THREADS = "1"
function Invoke-GraspReview([string]$Code) {
    python -B -X utf8 "$g/$Code.py" @args
    if ($LASTEXITCODE) { throw $Code }
}
Invoke-GraspReview capture build before source
Invoke-GraspReview take
Invoke-GraspReview plan first "$out/first/project.json"
Invoke-GraspReview plan final
Invoke-GraspReview capture first final
Invoke-GraspReview plan reverse "$out/final/project.json"
Invoke-GraspReview capture reverse
Invoke-GraspReview audit before first final reverse mirror moved
Invoke-GraspReview sample Between Draw
Invoke-GraspReview review_skin
Invoke-GraspReview sweep swept
Invoke-GraspReview plan rewind "$out/swept/project.json"
Invoke-GraspReview plan undo "$out/swept/project.json"
Invoke-GraspReview capture swept rewind undo
Invoke-GraspReview audit swept rewind swap miss
Invoke-GraspReview sample Swept Attached Playback
Invoke-GraspReview review_skin swept
Invoke-GraspReview metrics
Invoke-GraspReview verify_space
Invoke-GraspReview verify_video
```

## 资料与使用范围

[存档源码与四手复核](../../../../Tools/Verification/PartnerGripRetake/) 和 [骨权重选区](../../../../Tools/Verification/SurfaceGrip/) 提供片场内部的采样依据。只在私有副本组装回读探针，角色、工程、Player 和素材沿用原包许可，未放进本目录。参考 [Unity BakeMesh 文档](https://docs.unity3d.com/6000.0/Documentation/ScriptReference/SkinnedMeshRenderer.BakeMesh.html)、[FABRIK 原论文](https://andreasaristidou.com/publications/papers/FABRIK.pdf) 与 [IPC 论文项目页](https://ipc-sim.github.io/) 核对蒙皮、保长逆解和离散检测的边界。文档和论文版权归各自权利人。实现使用片场双骨求解及独立编写的几何代码，未引入外部求解器。[前一轮资料和许可](../README.md) 另列 ContactOpt、HandoverSim、David Tart、Maya 和 Epic 的参考依据。
