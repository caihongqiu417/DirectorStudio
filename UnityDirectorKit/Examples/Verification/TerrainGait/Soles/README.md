# Einar 走坡时，靴底实际离地多远

用 0.2.2 的正常 Windows Player 打开《高地步态排演》，从起步、转身一直看到下坡收步。原速 24 fps，共 97 帧。影片左边保留作品摄像机的 640×360 画面，右边列出同一时刻两脚的测量值。正值表示脚在地面上方，负值表示穿入地面。[完整原速片与读数](SoleContact.mp4) · [原工程](../高地步态排演.director.json) · [Einar、CMU 与 Quaternius 署名](../ATTRIBUTION.md)

| 帧与时间 | 脚 | 绑定点 | 真实靴底最低点 | 在这一帧发生了什么 |
| --- | --- | ---: | ---: | --- |
| 1，0.042 秒 | 左 | −7.92 cm | −9.12 cm | 角色仍有 92.3% 待机权重。靴底所处坡面比根节点下方高 9.72 cm。与同秒静止姿态相比，骨盆只升了 0.25 cm。 |
| 76，3.167 秒 | 右 | +6.11 cm | +2.17 cm | 绑定点高估离地 3.94 cm。左靴最低点离地 1.74 cm。原动作的落脚线索指向右脚。 |

每帧对两只靴子各烘焙 3,692 个鞋底顶点，逐个测量到正下方地面的垂直距离，再用物理射线确认最低顶点。取左右鞋中较低的一只，全片范围是 **−9.12 cm 到 +2.07 cm**。最低点的顶点编号随脚掌滚动而变化。CSV 每帧两行，`side` 的 L、R 指演员自己的左右，世界坐标与间隙单位均为米。`anchor` 是绑定点，`sole` 是最低顶点，`sole_p05_gap_m` 是该鞋 5% 顶点间隙的分位数。用各点的 Y 坐标减去本行对应的地面高度，就能从原始定位复算间隙。[194 行测量表](sole-contact.csv) · [原版绑定点记录](../frames.csv) · [实测探针](../../../../Tools/VerifyTerrainGaits/Soles/FootDiagnostic.cs.txt)

Kovar、Gleicher 和 Schreiner 的脚滑清理论文以**已知的脚跟、前脚掌支撑区间**为输入，解算一段连续动作。此处的 `support_score` 是我们另作的运动学推断。坡道和楼梯取原动捕的足部速度，连续 60 毫秒低于 0.22 m/s 提供落脚线索，平地循环则补回估算的前进速度并检查鞋高，待机视作双脚支撑，再按播放器权重合并。数据没有力板记录。取分数至少 0.65 的 84 个单脚帧，恢复同一基础姿态后分别试一次现有单腿 IK。真实靴底间隙绝对值的 95 分位从原始 8.36 cm，变为按绑定点修正的 7.39 cm、按靴底几何修正的 4.89 cm。后两项是单帧实验，原速影片展示原始表演。[Kovar 等人的原论文，第 2、4 节](https://research.cs.wisc.edu/graphics/Papers/Gleicher/Mocap/cleanup.pdf) · [作者实验室的支撑约束接口](https://research.cs.wisc.edu/graphics/Gallery/FootskateSolver/footskate.html) · [SDK 的两骨 IK](../../../../Packages/com.cinematic.director/Runtime/Cast/CastPerformer.Contact.cs)

三条动捕还各做了 101 个相位的独播对照，在统一腿长后比较关节相对各自首帧的垂直变化。原始骨盆高度扣除两次左脚落地点所定坡面的升降，踝高度则相对同侧髋。下台阶右踝在整周期的绝对差 95 分位为 5.66 cm，前 78% 为 0.86 cm。末段烘焙含首尾接合处理。这项量度描述源演员与 Einar 之间的动作差异，作品现场的碰撞距离记录在上表。[两侧关节汇总](retarget-summary.csv) · [动作源帧与重定向配方](../../../../Tools/PrepareGaits/README.md)

在 `UnityDirectorKit` 目录运行 `python Tools/VerifyTerrainGaits/Soles/check.py`，标准 Python 即可重算以上区间与分位数。要重新采集靴底，请先按父工具说明准备 0.2.2 的临时 Unity 宿主，然后运行 `python Tools/VerifyTerrainGaits/Soles/capture.py --host <同一临时宿主> --editor <Unity.exe>`。它独立构建并启动 Win64 Player，逐帧对照 194 行结果，把采集的顶点位置、动作权重、骨盆和踝高度、两次 IK 的结果写入宿主的 `Out/Soles/samples.json`。取姿态和碰撞均按作品时钟。实测条件为 Unity 6000.2.6f2、D3D11、RTX 5070 Ti Laptop。[基础宿主的复测步骤](../../../../Tools/VerifyTerrainGaits/README.md) · [复算脚本](../../../../Tools/VerifyTerrainGaits/Soles/check.py)
