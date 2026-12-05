# 真实动捕的重定向与脚底支撑

在独立 Windows 客户端打开 [Einar 的排练工程](Einar-承重排练.directorpack) 或 [Sintel 的排练工程](Sintel-承重排练.directorpack)。两份作品共用 CMU 18_04 同一人的一轨拉拽表演，各自有可编辑的动作、走位、镜头与地板。工程从安装片库加载同名电影演员。选中演员，在走位面板开关「双脚贴合地面」，按空格看完整 72 帧。在右脚停住的第 7–18 帧来回拖动，可对着地板缝观察鞋底。

[源骨架、裸重定向与双脚贴地，24 fps 原速](源骨架与双演员-原速.mp4) 每一行展示同一演员。第一列从原始 BVH 的局部旋转与位移独立计算 19 个关节，按此演员的腿长换算到米。中、右两列分别是客户端关闭、开启承重修正的实拍。[旧版与新版的完整 3 秒对照](脚底修正前后-原速.mp4) 用同一摄影机和素材，分别在两版运行时从实录重新提取走位。场内相机位置为米制 (1.30, 1.65, 5.10)，看向 (−1.04, 1.00, −0.26)，焦距 39 mm，f/11。两个演员都在 120 Hz 原片的第 0.18 秒起按原速播放，棚拍实机每格 448 × 448，画面不插帧。

## 两副骨架的测量

表中数字是脚踝在支撑区间内偏离第一帧的最大水平距离，单位厘米。原片在停脚时也有脚掌滚动和测量抖动。检测区间来自原片，脚踝速度小于 0.16 m/s、接近该脚在选段的低位，连续至少 4 个作品帧。第二个工程使用另一条 18_08 交谈实录，从第 0.6 秒起向前播放 96 帧，最终演员朝向另转 67°。[全部窗口、膝肘、转身、鞋底距离及倒拖记录](实测.json)

| 实录、支撑脚和作品帧 | 演员 | 源 | 旧版 | 按腿长校准 | 加承重修正 |
|---|---|---:|---:|---:|---:|
| 18_04 拉拽，右 7–18 | Einar | 2.12 | 20.6 | 6.27 | 2.29 |
| 18_04 拉拽，右 7–18 | Sintel | 1.95 | 12.8 | 5.07 | 2.18 |
| 18_04 拉拽，右 28–37 | Einar | 1.06 | 14.5 | 3.67 | 1.63 |
| 18_04 拉拽，右 28–37 | Sintel | 0.97 | 9.2 | 3.88 | 2.16 |
| 18_08 交谈，右 2–35 | Einar | 2.1 | 18.1 | 3.1 | 1.94 |
| 18_08 交谈，右 2–35 | Sintel | 1.9 | 10.7 | 2.8 | 1.62 |

从旧版拉拽到新版，Einar 的右肘、右膝在裸重定向下都能复现原片的弯曲角。滑步主要来自旧版用头到髋的长度换算骨盆位移和走位。电影角色的头骨枢轴、头身比例与人类记录相差很大，实际腿摆抵消不了这份位移。现在按双方可匹配的大腿与小腿长度换算。导演新提取的走位随之改变，已有工程保存的路线仍按导演给的关键帧求值。

承重阶段另量源脚和重定向鞋的相对髋部轨迹，只修应该停住时多出来的那段位移。运行时用源脚低速且接近另一只脚的时段判定承重，约 0.1 秒交还给原动作。角色鞋的前掌、跟部、内外缘从主权重在脚和脚趾上的实际网格取样，再用场景踏面、骨盆高度与两节腿 IK 求最终姿势。IK 使用目标骨架原有的两段骨长。动作层与原生片段继续按原权重混合，姿势给定作品帧即可重算。[重定向](../../../Assets/Runtime/ActorMotionRetarget.cs) · [鞋底和腿部求解](../../../Assets/Runtime/ActorTerrainFeet.cs) · [在动画层中合成](../../../Assets/Runtime/StagePlayback.Retarget.cs)

为检查是否真的踩稳，探针每 3 帧独立对全部足骨和脚趾主导的蒙皮网格调用 BakeMesh，量最低顶点相对真实地板的有符号高度。18_08 旧的鞋底处理让 Einar 四段支撑中位落在地下 2.05–2.80 cm，Sintel 鞋底悬空 3.56–4.70 cm。校准后两个演员各段中位都在地下 0.04–0.10 cm。Sintel 仍出现单次约 0.91 cm 入地、约 0.81 cm 悬空。两份工程逐帧倒拖，两个演员的 19 个关节世界位置与正播逐帧一致，输出精度内最大差为 0 mm。

## 原速观察与适用范围

拉拽时，改前最显眼的问题是脚掌踩住后整个身体继续横移。改后脚停在同一条板缝附近，髋肩仍继续转，下一步也还在。源骨架与成片肩线的单帧转向最大约 4.43° 和 4.42°，本段没有多出突然掉头。衣服和包仍很贴身，伸手后的指形变化少，目光没有跟住另一位演员。这个工程只放入同期录制的单人一侧，用于检查同一表演怎样落在两副骨架上。

Sintel 交谈时为了贴住实际鞋底，右膝与源片弯曲角的第 95 百分位偏差为 11.0°。拉拽时两膝的偏差为 7.5–7.8°。Einar 拉拽为 4.0–4.5°。地面接触精度、骨架比例和保持原片膝形之间还有取舍。这里量到的是鞋底几何与骨架运动，肌肉挤压、两人拉扯的实际传力、手掌互相接触、衣服与发丝动力学需要其他实测。棚拍灯、平面地板和 448 像素实机反映当前工作预览，电影级成片质量仍未达到。

## 复现

在仓库根目录准备已构建的 Windows 客户端及 Unity 6.2，执行下列命令。每个采样脚本使用一个临时 Player，不写正式构建。原始姿势、逐帧图片和可直接继续编辑的完整工程位于 `Evidence/MocapBody/`。公开作品包只依赖随客户端安装的 Einar、Sintel 片库，包内附原动捕与许可。

```powershell
python -X utf8 Tools/Verification/MocapBody/sample.py base-pull --take 18_04 --seconds .18 --frames 72 --mode raw --baseline-revision 3a800fe21790f74b9d3fd7ee32e0c860ff9582a6 --pictures
python -X utf8 Tools/Verification/MocapBody/sample.py final-pull --take 18_04 --seconds .18 --frames 72 --mode raw --pictures
python -X utf8 Tools/Verification/MocapBody/sample.py sole-pull --take 18_04 --seconds .18 --frames 72 --mode supported --pictures
python -X utf8 Tools/Verification/MocapBody/sample.py before-talk --take 18_08 --mode raw --baseline-revision 3a800fe21790f74b9d3fd7ee32e0c860ff9582a6
python -X utf8 Tools/Verification/MocapBody/sample.py leg-talk --take 18_08 --mode raw
python -X utf8 Tools/Verification/MocapBody/sample.py sole-talk --take 18_08 --mode supported
python -X utf8 Tools/Verification/MocapBody/compare.py all
python -X utf8 Tools/Verification/MocapBody/sample.py reopened --reopen-packs
```

Kovar、Schreiner 与 Gleicher 的 SCA 2002 工作讨论了支撑区间切换和二段 IK 带来的连续性问题。这里使用片场现有解析 IK 和针对鞋底的实现。动捕由 Carnegie Mellon Graphics Lab 录制、Bruce Hahne/cgspeed 转为 BVH。Sintel © Blender Foundation，CC BY 3.0。Einar Rig (CC-BY) Blender Foundation | studio.blender.org，CC BY 4.0。[作者的 Footskate Solver 与论文](https://research.cs.wisc.edu/graphics/Gallery/FootskateSolver/) · [动捕数据与条款](https://mocap.cs.cmu.edu/) · [动捕原件固定镜像](https://github.com/una-dinosauria/cmu-mocap/tree/09a07f54f3bbb58797325f009282d0b2048a2871) · [角色与动捕署名](../../../Assets/StreamingAssets/Licenses/CMUStagePerformance.txt)
