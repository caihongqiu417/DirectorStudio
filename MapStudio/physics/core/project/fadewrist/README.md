# 交接时腕点为什么还会跳

三件作品按 24 fps 逐帧对齐。取播放器已写出的四手、道具表面和世界骨架。这里仅做离线复算和 EX1 副本，未开启引擎或改动原件。两份可供实采的副本为 [第 1 件](~/Documents/ZaojingReview/CinePhysics-1213/core/project/fadewrist/stable-gJLeJA/1.directorpack) 和 [第 2 件](~/Documents/ZaojingReview/CinePhysics-1213/core/project/fadewrist/stable-gJLeJA/2.directorpack)。第 0 件保留已有轨。

## 三轮实采

按 [原动作](~/Documents/ZaojingReview/CinePhysics-1213/core/project/castinput/host-vmi2oavz/receipt.json)、[整量推开](~/Documents/ZaojingReview/CinePhysics-1213/core/project/casttrial/host-u5cq_o3x/receipt.json)、[按交接权重推开](~/Documents/ZaojingReview/CinePhysics-1213/core/project/castfade/host-8d4s4ww6/receipt.json) 读入。后两次是同一份工程，核验输入、四份采样摘要、道具位姿、归属和源码差异。首轮动作或握面可能不同，单独列作对照。帧号从 0 起，步长记在后帧。

* 第 0 件已有交接轨，末次推开仍用全权重。后两轮收据完全相同。F43 切入冻结的 Idle，混合 4 个区间。F44 至 F47 递出腕点依次移动 130.91、130.62、129.90、128.59 mm，首轮也一样。F44 骨盆只走 1.29 mm，锁骨起点 10.83 mm，上臂根 23.37 mm，肘 64.41 mm，道具 138.07 mm。腕世界转角 17.92°，相对前臂仅 1.65°。这是整条手臂跟随片段切换，F63 才交接。
* 保留 F43 和 F47 的姿态，腕和道具首末弦长 495.70、518.82 mm。四个间隔中的最大一步至少为 123.92、129.71 mm。若用 60 mm 作为试算上限，两者都至少需要 9 个间隔，起停缓冲会需要更多。可在上游延长动作重叠并复核足底支撑。这里没有重排原动捕。
* 第 1、2 件 F24 接方从 F23 无修正突然变为约 156.16、157.70 mm 的整量位移。改成 0.6064 权重后，原约 192.07、194.22 mm 的腕步仍有 132.52、134.19 mm。反解得到末次推开前的步长 44.99、45.91 mm，推开量的帧差 98.12、99.14 mm。两项是矢量相加。实测手物仍交叉 38、300 对三角面。
* F32 递出手沿握面法向的相反一侧可能已离物。两种网格平移估计都没有手物相交，较小的投影间隙分别为 10.46、3.26 mm。沿指定方向整量推开仍走 296.07、302.22 mm，减权后实测相交 71、331 对。F34 整量位移达 347.71、324.80 mm，F35 权重归零，整量版回跳 357.32、334.91 mm。减权降低峰值，但 F31 至 F33 仍有手手交叉。

追溯 [StagePlayback.HandGrip.cs 第 58 至 82 行](~/Documents/ZaojingReview/CinePhysics-1213/core/project/castfade/host-8d4s4ww6/sources/Runtime/StagePlayback.HandGrip.cs#L58) 及 [PropMeshSurface.cs 第 75 至 93 行](~/Documents/ZaojingReview/CinePhysics-1213/core/project/castfade/host-8d4s4ww6/sources/Runtime/PropMeshSurface.cs#L75)，末次推开取指定方向扫过投影重叠面的最大分离量，无法单靠它判断当前是否正在穿入或已从另一边离开。建议在连续时段使用局部接触见证与相对速度，保留最近可行的接触侧，分离时解除单向约束，再用全程扫掠阻止中途穿物。

[diagnose.py](diagnose.py) 用两轮实采的上臂世界旋转及前臂局部旋转，沿最短四元数弧外推到零权重。要求零至不足一的权重、无半周歧义、同一肩点和腕向，双向重投影差小于 0.002 mm。反推位移偏离握面法向的残差最大 0.119 mm。末次求解前没有直接采样，分别逆移两份实际手网格作敏感度检查。两种估计同一顶点最大可差 22.17 mm，尤其不能用它们证明腕缝已分离。实采面数与推测面数在 [逐帧记录](~/Documents/ZaojingReview/CinePhysics-1213/core/project/fadewrist/cause-btbfwds_) 分列。

## 只改空手

[route.py](route.py) 在接方 F20 至 F27、给方 F27 至 F35 构造两端固定的候选弧。方向由物体世界姿态给出，半径每 25 mm 一档，最多 250 mm。以腕步、二阶差分和偏移峰值排序。沿用 [三角面线性扫掠](../sweep/Linear.cs) 与 [批量筛选](../exchangefit/Probe.cs)。任何交叉或未决均淘汰。保留接手前后的全部原腕向、物体和归属。

1. [原候选](~/Documents/ZaojingReview/CinePhysics-1213/core/project/fadewrist/route-0g3xxrw2) 从减权采样求腕点，内含的肘指标只用于初筛。插入非空轨后旧程序会切回整量底座，必须先换算绝对目标。
2. [离线首版](~/Documents/ZaojingReview/CinePhysics-1213/core/project/fadewrist/targets-nuQx9C/report.json) 直接调用原 exchange 求解器。两件都可达，活动帧最小臂展余量 22.04 mm。整量底座 F34 到 F35 的肘偏向变化 105.48°、105.30°，直接沿用每帧肘向会把肘步推到 192.19、182.91 mm，相对肘转角 94.72°、90.00°。此版只作失败对照。
3. [稳定肘副本](~/Documents/ZaojingReview/CinePhysics-1213/core/project/fadewrist/stable-gJLeJA/report.json) 复用相同腕点。把两端肘向分别最短旋转到当前肩腕轴的正交平面，在轴上用平滑权重过渡。按原两骨长度求出肘点。两段世界转动先在端点间球面插值，再用最小转动使每根骨的实际局部轴对准目标。腕世界旋转不变。写入标准 EX1 键，重开检查除 holdTrack 外的工程数据未变。去掉此轨即可回到整量底座，保留原包可撤销至字节相同。

以下为 [独立重读副本后的预测](~/Documents/ZaojingReview/CinePhysics-1213/core/project/fadewrist/audit-18zrqy3y)。表格只计对应空手时段。位移为相邻帧毫米，转角为相邻帧度数，腕弯为肘至腕与腕至中指根之间的最大夹角。

|件与角色|腕步|肘步|肘相对上臂转角|腕相对前臂转角|腕弯|
|---|---:|---:|---:|---:|---:|
|1 接方|46.16|31.09|12.11|35.04|86.96|
|1 给方|40.43|42.16|11.21|27.82|74.79|
|2 接方|60.14|35.38|15.26|33.38|79.38|
|2 给方|40.79|37.66|9.05|27.27|71.68|

全片递出腕步峰值仍有 71.73 mm 和 67.33 mm，出现在未修改的 F15 和 F13。第 1 件递出最大腕弯比减权版增加约 0.13°。F27 不改，原实采两件给方与接方的手面距离分别为 0.459 / 0.446 mm、0.486 / 0.487 mm。对应掌垫距离分别为 13.51 / 14.18 mm、1.24 / 1.40 mm。手面接近无法证明已经夹稳。

对两种底座的实采网格分别做刚性平移，空手区间内逐段与其余三手、实物扫掠均未发现相交或未决。这不能代替重蒙皮或引擎子帧检测。持物手已有交叉仍在。第 1 件 F34 至 F48，第 2 件 F15 至 F20 及 F34 至 F70 有手物相交，其中 F49 起已离开持有时段。交叉数是三角面配对数。没有测上臂、袖口和躯干的全身碰撞。禁止据此自动批准整段。

## 播放器回读

主线另行回读了同摘要的两份作品。[native.py](native.py) 用 [实际签收数据](~/Documents/ZaojingReview/CinePhysics-1213/core/project/castpath/host-faq5kx7c/receipt.json) 独立核对 [第 1 件](~/Documents/ZaojingReview/CinePhysics-1213/core/project/fadewrist/native-s4iwvv1r/1.native.json) 和 [第 2 件](~/Documents/ZaojingReview/CinePhysics-1213/core/project/fadewrist/native-s4iwvv1r/2.native.json)。153 帧最大腕点误差 0.000707 mm，最大肘点误差 0.000377 mm，上臂、前臂及手的世界旋转误差均低于 0.000029°。586 个未改手帧、153 个物体帧的三角顶点逐一相同。归属、物体位置、朝向和缩放保持原值。

重蒙皮后，两件 30 个空手区间逐段对其余三手和道具扫掠均未检出交叉或未决。实际蒙皮与整量底座的纯平移预测最多相差 23.67 和 22.82 mm。空手离物有回摆。第 1 件给方 F28 至少离物 16 mm，F29 又靠近至 5.03 mm。第 2 件接方 F25 为 4.47 mm，F26 又退到至少 16 mm，F27 才到 0.487 mm。表面报告仅有 lowerMm 的帧是距离下界。仍需结合持物穿插和腕弯逐镜决定。

主线同机位原速对照已按 film.json 校验影片摘要。可查看 [第 1 件正面](~/Documents/ZaojingReview/CinePhysics-1213/core/project/castpath/series-rj3pm8i8/film-9e0wvlno/1-front.mp4)、[第 1 件背面](~/Documents/ZaojingReview/CinePhysics-1213/core/project/castpath/series-rj3pm8i8/film-9e0wvlno/1-reverse.mp4)、[第 2 件正面](~/Documents/ZaojingReview/CinePhysics-1213/core/project/castpath/series-rj3pm8i8/film-9e0wvlno/2-front.mp4) 和 [第 2 件背面](~/Documents/ZaojingReview/CinePhysics-1213/core/project/castpath/series-rj3pm8i8/film-9e0wvlno/2-reverse.mp4)。

## 接入与复现

输入是整量 casttrial 的原包、该件收据，以及同一轮 world.json 与 states.json 的字节。传稳定肘版同目录的 target.json。程序对给方和接方分别使用 giverDelta、receiverDelta，逐帧 Unity 世界 XYZ 米，转换函数翻转一次 X。首版目录的 wrist.json 同时保留 trial、fade、goal、trialDelta 和 fadeDelta。接方仅 F21 至 F26，给方仅 F28 至 F34 非零。三处端点固定。骨长与 FK 位置容差 0.01 mm，独立双精度 FK 误差低于 0.000001 mm。实际引擎需另验。

```js
import {stableRehearsal} from './transport.mjs'
const trial = await stableRehearsal(source, receipt, {world, states, target})
// trial.bytes 供隔离重播。确认前不更新工程。
```

只对连续、两端有原姿势的单一成功交接使用。遇反向共线、直臂缺少参考肘向、半周歧义、断键、底座不符或臂展不足会拒绝。此接口依赖 [exchange](../exchange/index.mjs) 和具备 EX1 读取能力的宿主。宿主读取时应保持原有完整强度的接触解算，应用键前校验肩、肘、腕和道具，应用后重新核对手面与肩肘腕。

从仓库根运行。使用本机已有 Python 3.14、NumPy、SciPy、.NET 10 SDK、Node 与 MapStudio 依赖。无需网络或引擎。命令默认使用已冻结的上一阶段输入，每次创建新的输出目录。若串联新结果，export.mjs、stable.mjs、audit.py 可在根路径后附目录名与其 summary.json、report.json、report.json 的 SHA-256。

```powershell
$base = '~/Documents/ZaojingReview/CinePhysics-1213/core/project'
$code = 'MapStudio/physics/core/project/fadewrist'
$env:FADE_HOME = $base
$env:TEMP = $env:TMP = $env:MAP_DIST = "$base/fadewrist"
$env:OPENBLAS_NUM_THREADS = $env:OMP_NUM_THREADS = $env:DOTNET_PROCESSOR_COUNT = '1'
python -B -X utf8 "$code/diagnose.py" $base
python -B -X utf8 "$code/blend.py" $base 60
python -B -X utf8 "$code/route.py" $base
node "$code/export.mjs" $base
node "$code/stable.mjs" $base
python -B -X utf8 "$code/audit.py" $base
python -B -X utf8 "$code/native.py" $base
python -B -X utf8 "$code/test_recover.py" -v
node --test "$code/transport.test.mjs"
```

本机 2 项 Python 测试与 4 项 Node 测试通过，含两件全部 26 个活动键的镜像换位、反向重算、按字节重建、副本约束与失效测试。反向测试针对关节求解。当源动作、走位、时长或物体改变时必须重新采样和规划。
