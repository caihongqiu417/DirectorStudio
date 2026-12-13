# 剧情演员接触

独立 Node ESM 接入面 `index.mjs`。进度、限制、证据见 [STATUS.md](STATUS.md)。只读输入，右手 Y 向上、米、秒、千克、弧度，世界旋转 xyzw。

直接双击 `C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/actors/production/ActorStudio.html` 进入离线演员工作台。[操作与构建](workbench/README.md) 包含确认、撤销、导出和离线浏览器测试。当前用于接线和核验的数据位于 `production/release`，`final` 只用于第一版基线比较。

```js
import {createSystem} from './MapStudio/physics/actors/index.mjs'
const solver = createSystem({floor:0})
const before = solver.snapshot()
const {actors,events,channels} = solver.step(frame)
solver.restore(before)
```

输入演员用稳定字符串 id，joints 是世界坐标表，使用 Pelvis、Spine、Chest、Neck、Head，以及左右各自的 LeftThigh、LeftShin、LeftFoot、LeftToes、LeftUpperArm、LeftForearm、LeftHand，右侧换 Right。分辨率到掌、足层级。输出 actors 给后续交互层，channels.actors 提供逐演员代理和接触信息。

```js
import {analyzeTrack, createSystem} from './MapStudio/physics/actors/index.mjs'
const surfaces = [{id:'a', supports:['seat','hand'], position:[0,.35,0],
  rotation:[0,0,0,1], halfExtents:[.26,.03,.175]}]
// samples 是输入演员逐作品帧的 joints 数组，surfaces 保留原始表演中的参考位置。
const track = analyzeTrack(samples,{fps:30,surfaces})
const actors = createSystem({surfaces,tracks:{lead:track}})
const edited = samples.map((joints,tick)=>actors.step({
  tick,time:tick/30,dt:1/30,actors:[{id:'lead',joints}],
  bodies:[{id:'a',position:[0,.45,0],rotation:[0,0,0,1]}],events:[]
}))
```

## 逐帧接口

按 [core](../core/README.md) 的 actors 阶段接入。用源动画和参考道具生成一次计划，作品帧从 0 开始。换演员走位或重剪后重算计划，换椅高时仅替换 frame.bodies 中的姿态。不要把上一帧求解后的演员传回。下游可以直接使用输出的 actors。手指、腕转和整套蒙皮仍由下游根据新骨点解算。

- `readAcclaim`、`readBVH` 由[采样模块](sampling/STATUS.md)提供。按源时钟裁剪，在局部空间做四元数球面插值，然后做前向运动学。返回 samples、rotations 及帧映射。只使用 samples 时无法恢复原始骨轴扭转。`exportBVH` 的米制 19 关节约定见[导出说明](export/STATUS.md)。`auditTake` 输入逐帧参考与演员数组，检测骨长、滑脚、有限盒、速度以及帧间相交，见[独立复核说明](audit/STATUS.md)。
- 计划中 `hand.slide` 为真时，手掌沿参考面保留原动捕切向轨迹，法向受约束。若输入包含 `actor.hands.left/right` 的世界 palm、wrist、elbow、normal、pads、fingers、rotation、forearmRotation，或 joints 中有腕掌与手指附属点，则跟随腕位和前臂方向刚性移动。已有前臂与手部的 rotations 使用世界 xyzw。上身其余关节旋转需要接收端从位置重建，手指没有逐节求解。
- `channels.actors[].sweeps` 独立记录求解后髋、胸及双肩探头与球形障碍物在相邻帧直线插值时的相交。fraction 为进入比例，gap 是区间最小球面间隙，endGap 是当前帧间隙，started 表示区间开头已有接触。可与求解前的 `actor.impact` 对照。遇到高速穿越时，道具轨迹仍由调用者控制。

- `analyzeTrack(samples,{fps,firstTick,floor,rig,surfaces})` 离线从源帧检测支撑窗，返回可编辑的 contacts 数组。firstTick 默认为 0，间隔按作品帧计，start、end 均包含。足使用跟与趾的位置、速度和连续时间，坐撑使用双股骨根中点及膝高，掌垫和背垫按与有限矩形距离检测。只在配置了对应支持面时推断坐靠或手撑，候选不代表实测受力。未提供计划时仍提取身体代理、处理地面、球形障碍和有限盒避让。
- `surfaces` 的每项是参考姿态、正半尺寸 halfExtents 和用途 supports 数组。水平坐面 seat、水平掌托 hand 取局部 +Y，直立背垫 back 取局部 +Z，支持绕世界 Y 旋转。实际道具从帧 bodies 按 id 取，缺省沿用参考。地面 floor 是世界 Y 高度，null 关闭落脚处理。rig.heel、toe、seat、hand、back 是米制接触半径，默认分别为 0.08、0.035、0.08、0.035、0.09。提取与求解请使用相同配置。传给 createSystem 的 tracks 以演员 id 为键。
- `obstacles:[{id:'prop',radius:.095,clearance:.11}]` 使用逐帧世界球心。胸、髋、双肩做相对运动的线段与球检测，偏移有阻尼，最大 0.16 m。actor.impact 的 fraction 是上一帧到本帧的相交比例，sweptOnly 表示该探头到这一帧末已经分离，speed 为进入法向速度 m/s。检测基于未避让的轨迹。它不会给道具施加冲量。actor.contact 和 actor.release 是计划内支撑就位与离开事件。
- `channels.actors[]` 按 id 查找。proxies 的 a、b 是当前胶囊中心线端点，va、vb 是 m/s，退化成球时两点重合。contacts 给出 gap、error、weight、touching，背靠的 part 是实际先贴靠的躯干或肩部代理，toeRoll 是以趾为轴的抬跟弧度。soleGaps 是每侧两垫最低点距地面。clearances 返回各代理到有限盒的中心线最短距离减半径，负值指示相交，中心线穿盒时数值饱和，不能解释成穿透深度。diagnostics 标记超过 1 mm 的代理交叠和未到位的支撑。遮挡、皮肤、衣物及椅腿不在此检测内。
- 连续播放时用 snapshot 和 restore 跨帧恢复，回跳交给 createTimeline。直接跳帧会清掉前一帧的速度、碰撞反应和事件连续性。所有距离都以关节代理为准。当前未做演员间相互推搡、全身自碰撞、平衡力矩、复杂网格或斜面求解。

## 复现

在仓库根目录使用 PowerShell。先按下文准备 CMU 文件并初始化 ACTOR_HOME。Node 24 运行求解。回放脚本另用 Python、NumPy、OpenCV 和 FFmpeg，CPU 单线程编码。重新验证请另用目录名，避免覆盖已有证据。

```powershell
$a = 'MapStudio/physics/actors'
$env:ACTOR_HOME = "$HOME/Documents/ZaojingReview/CinePhysics-1213/actors"
$env:TMP = $env:ACTOR_HOME
$env:TEMP = $env:ACTOR_HOME
$env:MAP_DIST = "$env:ACTOR_HOME/dist"
$env:PYTHONDONTWRITEBYTECODE = '1'
$env:OPENBLAS_NUM_THREADS = '1'
$env:OMP_NUM_THREADS = '1'
node "$a/review.mjs" run repeat
$env:ACTOR_REPORTS = "$env:ACTOR_HOME/repeat"
node --test --test-concurrency=1 "$a/actors.test.mjs"
python -B "$a/playblast.py" repeat high:raw high low --name review
python -B "$a/playblast.py" repeat high:raw high low --name review --watch --inspect 54 73 312 332 518
python -B "$a/playblast.py" repeat original high moved --view reverse --name reverse
python -B "$a/playblast.py" repeat moved:raw moved --view orbit --name orbit
```

新环境需在 ACTOR_HOME 放置 [14.asf](https://mocap.cs.cmu.edu/subjects/14/14.asf) 和 [14_31.amc](https://mocap.cs.cmu.edu/subjects/14/14_31.amc)，然后运行一次 `node "$a/review.mjs" init`。初始化拒绝覆盖已有 take.json，读源时校验 SHA-256。采样支持小数帧率。旧版 motion.mjs 留作独立整数时基对照。

用 PowerShell 7 运行以下命令可在独立目录预览实际编辑。height 是米制座面顶高，walk 是走位偏移，yaw 是绕 Y 转角。

```powershell
node "$a/review.mjs" preview check01 '{"height":0.48,"walk":[0.075,0,-0.035],"yaw":0.14}'
python -B "$a/playblast.py" check01 original candidate --name compare
```

用户确认后用 `node "$a/review.mjs" commit check01` 更新该样本。撤销和重做分别用 `undo check02` 和 `redo check03` 作为 review.mjs 的参数，各自先输出 original、candidate 和 preview，再按相应标签提交。源版本变化会拒绝旧预览。此工作流仅作用于 ACTOR_HOME/take.json。

提交会核对工程版本、动作源、预览回执和候选数据的 SHA-256，再以同目录原子替换写入。升级前生成的预览需重新生成。写入期间使用 .review.lock 排他锁。异常中断遗留锁文件时先核对其中进程号，确认没有进程正在写入才可清理。这是本地防误提交机制，不提供身份认证。

## 依据

- [David Tart 审片](https://content.animationmentor.com/pdfs/AnimationMentor_TipsTricks_EveryAnimator.pdf#page=45)、[Maya Playblast](https://help.autodesk.com/cloudhelp/2024/ENU/Maya-Animation/files/GUID-1C6EDC8D-DA67-490E-81F1-1205336DEBD9.htm)、[Epic Rewind Debugger](https://dev.epicgames.com/documentation/en-us/unreal-engine/animation-rewind-debugger-in-unreal-engine) 用于确定整段原速缓存、标帧和回放方式。
- [Kovar、Schreiner、Gleicher，SCA 2002](https://research.cs.wisc.edu/graphics/Papers/Gleicher/Mocap/cleanup.pdf) 的脚撑约束和过渡思路，[Epic Motion Warping](https://dev.epicgames.com/documentation/en-us/unreal-engine/motion-warping-in-unreal-engine) 的目标时窗，以及 [ozz-animation IK](https://github.com/guillaumeblanc/ozz-animation/blob/master/src/animation/runtime/ik_two_bone_job.cc) 的双骨方向约束。论文与文档版权归原作者，ozz 使用 MIT。独立实现，无第三方求解代码并入。
- [CMU 14_31 坐下与起身](https://mocap.cs.cmu.edu/search.php?maincat=5&subcat=1)，[单位换算](https://mocap.cs.cmu.edu/faqs.php)。[CMU 数据条款](https://mocap.cs.cmu.edu/) 允许研究及随产品使用，禁止直接转售动作数据（含转换格式）。The data used in this project was obtained from mocap.cs.cmu.edu. The database was created with funding from NSF EIA-0196217. 项目自带 BVH 来源另见 Assets/StreamingAssets/Locomotion/LICENSE.txt、Fight/来源与许可.md。
