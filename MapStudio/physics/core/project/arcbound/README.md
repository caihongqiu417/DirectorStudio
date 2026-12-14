# 固定肩腕后，伸肘还能放慢多少

[速度下界](~/Documents/ZaojingReview/CinePhysics-1213/core/project/arcbound/bounds-918y4jnv) · [腕缝离线预览](~/Documents/ZaojingReview/CinePhysics-1213/core/project/arcbound/join-bu1ys3wk) · [反向、换侧与另一作品复核](~/Documents/ZaojingReview/CinePhysics-1213/core/project/arcbound/check-5owzbsbm)

分析 [上次实采](../twistplane/README.md) 两件 24 帧每秒的正常交接。每件完整回放 52 帧。固定世界肩点、腕点、手腕方向和两段骨长，沿用原道具与接收者。本轮只读取采集并做离线预估，未再启动播放器，也没有更改保存的表演。

## 伸肘的下限

上臂、前臂长度为 r、s，肩腕距离为 d。两段朝前的骨轴夹角记为 β，伸直时 0 度。余弦定理给出 `cos β = (d² − r² − s²) / (2rs)`。绕肩腕轴转肘、绕骨轴转臂都不改变这三个长度。**固定肩腕时，实际伸肘角速度不能再减。** 前臂相对上臂的局部转角还含其它方向的转动，有少量可减空间。计算其下界时扣除了实采骨轴在各自骨骼局部坐标内的微小变化。

|实采帧段|前后肘弯|固定的伸肘量|局部关节转角|局部转角最多还能少|
|---|---|---|---|---|
|罗盘 F30→31|36.148° 到 4.659°|31.490°|31.605°|0.1161°|
|杯 F31→32|36.585° 到 8.490°|28.095°|29.879°|1.7840°|

若导演希望减慢伸肘，下面列出必须释放的几何余量。限速值仅为试算示例。表中第一种情况只允许最后一帧肩腕拉近。第二种情况允许整段每帧调整肩腕距离，给出全片中至少有一帧需改动的最小距离。保持腕点不动时，至少要由肩带提供相应位移。

|单帧肘弯变化上限|罗盘只改 F31|杯只改 F32|罗盘整段分配|杯整段分配|
|---|---:|---:|---:|---:|
|28°|0.904 毫米|0.033 毫米|0.739 毫米|0.026 毫米|
|24°|2.544 毫米|1.743 毫米|1.915 毫米|1.300 毫米|
|18°|6.210 毫米|5.515 毫米|4.179 毫米|3.687 毫米|
|12°|11.315 毫米|10.723 毫米|6.865 毫米|6.480 毫米|

`bounds.py` 把每帧可改距离变成允许的肘弯区间。从首帧开始与上帧允许区间外扩限速后的结果求交，二分查找能贯通全段的最小位移上限。反向取出一条满足条件的肘弯序列交叉检查。只考虑肩腕距离这一维，未计入锁骨方向、肩带长度、人体活动范围、衣物间隙或惯性。实际肩部解可能需要更大位移。

## 保持肩腕的腕缝试算

用 [移肘](../armplane/README.md) 和 [轴扭](../twistplane/README.md) 的同一套世界旋转约定。取前一轮真实给方腕缝中，比第三版同帧同材质多出相交面配对的帧，先独立调整肘平面和前臂扭转。必要时允许前一帧一起调整，配合上臂微转。沿用上次实采拟合的前臂顶点变化，复算严格相交对数。角度试探各加减 0.05 度时也要求逐材质的预测计数相同。没有按作品或指定帧选择修正。

|罗盘帧|第三版相交对数|上次实际相交对数|本轮估算|移肘|局部腕弯变化|
|---|---:|---:|---:|---:|---:|
|F16|70|67|66|0.602 毫米|+0.079°|
|F30|81|53|53|2.158 毫米|+0.089°|
|F31|62|68|66|1.506 毫米|+0.061°|

F16 的袖边对手套从 62 对降为 61 对，手套自身跨分组保持 5 对。F31 的袖边对手套从 49 对降为 47 对，两部分手套仍有 19 对。按帧和材质只累计增加量，罗盘相对第三版的新增计数从 7 降为 4，均在 F31。杯子没有这类新增，保持实采轨。

身体动作取舍如下。

- 预估罗盘肘关节转角峰值由 31.605° 至 31.589°，前臂轴扭峰值由 5.667° 至 5.412°。全片腕弯和腕相对前臂转角峰值不变。局部 F30 腕相对步角多 0.31°、肘相对步角多 0.83°。F32 肘步长多 1.11 毫米。
- [另一组候选](~/Documents/ZaojingReview/CinePhysics-1213/core/project/arcbound/join-ipopebcx) 可把 F16 局部腕弯减小 0.706°，代价是移肘 5.61 毫米和局部肘步长增加 4.97 毫米。优先使用上表的较小改动作为复测起点。
- **失败对照**中将 F31 单独还原到第三版。虽然能回到原有腕缝计数，肘关节转角峰值会从 31.605° 升至 38.004°，肘步长峰值会从 70.83 升至 85.95 毫米。结果保留在 `search[].reset`。

复用杯子采集拟合的系数重算罗盘三处，预测计数一致。镜像移位换手后，目标肘位一致。倒序重新计算伸肘限制，得到相同的全片最小距离改变量。另一作品的邻近面系数复测误差低于 0.00061 毫米，不能由此保证本次候选的新蒙皮精度。预测不含袖口以外的身体、肘缝、同组内自交、小数帧和可见范围。计数不代表穿入深度。

每件 `k.preview.json` 的 `changes` 仅供复查，`toDegrees` 是相对第三版的完整肘平面、前臂轴扭、上臂轴扭角，顺序见 `order`，单位度。肩点和手腕姿态改变后需重新计算。不能直接覆盖角度或套到别的肩带方案。

## 复现

从仓库根运行，复用 Python、NumPy、SciPy。所有证据输出都进入新目录。两个解之间可以共用已验证的实采输入。

```powershell
$p='MapStudio/physics/core/project/arcbound'
$r='~/Documents/ZaojingReview/CinePhysics-1213/core/project'
$o="$r/arcbound"
[void][System.IO.Directory]::CreateDirectory($o)
$env:TEMP=$env:TMP=$env:MAP_DIST=$o
$env:PYTHONDONTWRITEBYTECODE='1'
$env:OMP_NUM_THREADS=$env:OPENBLAS_NUM_THREADS='1'
$third="$r/exchange/host-h1j4nwdn"
$pivot="$r/swivel/host-fxe6jutl"
$current="$r/swivel/host-gm4mfemp"
$twist="$r/twistplane/twist-tcwtj5j7"
$pole="$r/armplane/pole-69jf4e8w"
$cover="$r/armcover/verify-82aa944b42/review-wlv3r1_9"
$wrist="$r/twistplane/wrist-4ivrpmoj"
python -B -X utf8 "$p/bounds.py" $r $current $twist $pole
python -B -X utf8 "$p/joins.py" $r $third $pivot $current $twist $pole $cover $wrist
python -B -X utf8 "$p/joins.py" $r $third $pivot $current $twist $pole $cover $wrist --compact
python -B -X utf8 "$p/test_arc.py" $r $third $pivot $current $twist $pole $cover $wrist "$o/bounds-918y4jnv" "$o/join-bu1ys3wk"
```
