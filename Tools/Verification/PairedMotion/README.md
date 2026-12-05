# 双人同期动捕

片库中的「失足 · 撞向同伴」来自两人同期的 CMU 22_12、23_12，可在普通面板一次排入两条全身动作。[录制、许可与 Windows 复开实测](同期失足.md)

在「演员 → 表演」打开双人同期动捕，选搭档和片库中的交谈或握手，可选择将原始走位写成角色路径。两人的身体轨保留各自的源片段、朝向与起始采样；已有手工走位时可单独保留。自选两份 BVH 也经由同一入口。

在工程根目录运行 `python -X utf8 Tools/Verification/PairedMotion/verify.py`。Windows Player 在 Einar 与旅行装 Sintel 上重放 24 fps 的交谈，在 Einar 和骑士上重放 30 fps 的握手。交谈 418 帧，分别写入 35 和 47 个走位键；握手 77 帧，写入 18 和 21 个。测试检查两位演员的关节转动、倒拖、撤销重做和保存重开。示例两人的原始记录、角色编号、来源和许可随片库清单保存。[同期片库](../../../Assets/StreamingAssets/Examples/Motions/paired.json)

## 牵引段中两只手的距离

CMU 将 18_04 和 19_04 描述为甲拉动乙、乙抵住。随包的两份 BVH 是由原始采集转换而来。判断棚里脱手出现在哪一步时，先在这两份文件的坐标中测一次，再去量重定向演员的蒙皮。转换数据里距离最近的是两只右手。第 45 帧，腕部骨点相距 39.65 厘米，食指末端骨点相距 26.24 厘米。整段 82 帧中，两个食指末端最接近时仍有 20.04 厘米。录像描述没有给出牵引时的握法。这些距离也无法还原现场掌面间隙。导演要排持续贴手，可以在选定的时间段重新安排站位和接触。[CMU 采集目录](https://mocap.cs.cmu.edu/search.php) · [四种左右手组合逐帧数据](拉扯原始双手.json)

从工程根目录执行 `python -X utf8 Tools/Verification/PairedMotion/source_hands.py --output source-hands.json`。脚本直接按两份 BVH 的通道顺序和父骨架求世界位置，使用片库的长度换算，每个 24 fps 作品帧取最近的 120 Hz 实录样本，最后一帧取录制终点。两条轨道都从采样序号 1 起播。复测使用 NumPy 和 SciPy。[复测脚本](source_hands.py)

可并排看两位源表演者和 Windows 编辑器中的两位演员。左侧骨架按起始站位转到片场方向，图上白圈标出食指末端。右侧直接读取原版示例实拍的全部 82 帧，24 fps 原速。画面底部显示当前作品帧和源骨架的指端距离。运行 `python -X utf8 Tools/Verification/PairedMotion/compare_video.py` 可以重新生成。[双人源骨架与片场实拍](同期源双人和片场-原速.mp4)

## 按最终蒙皮核对两人的接触

Jin、Kim 与 Lee 用两位角色皮肤周围的特征点表示接近、搭靠和相对位置。Villegas 等把保留接触与减少模型相互穿入写成两个独立目标。两处研究给片场提供了一个具体的审片办法：先问双手是否靠得够近，再问贴近后皮肤、手套和手指有没有穿过去，最后回到原速看腕和肘是否突然翻动。两副骨架比例不同，单看腕骨之间的距离会漏掉这些问题。这两篇论文讨论的是各自的重定向方法；此处用片场已有的骨架、蒙皮与约束直接复测。[SCA 2017 双角色蒙皮空间关系](https://lava.kaist.ac.kr/wp-content/uploads/2017/06/sca17_latex_2Page_Abstraction.pdf) · [ICCV 2021 蒙皮接触与穿插](https://openaccess.thecvf.com/content/ICCV2021/papers/Villegas_Contact-Aware_Retargeting_of_Skinned_Motion_ICCV_2021_paper.pdf)
