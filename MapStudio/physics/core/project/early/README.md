# 交接前的手与道具避让

[正向原速](~/Documents/ZaojingReview/CinePhysics-1213/core/project/early/film-efbmyn15/front.mp4) · [反向原速](~/Documents/ZaojingReview/CinePhysics-1213/core/project/early/film-efbmyn15/back.mp4) · [局部半速](~/Documents/ZaojingReview/CinePhysics-1213/core/project/early/film-efbmyn15/slow.mp4) · [罗盘工程](~/Documents/ZaojingReview/CinePhysics-1213/core/project/early/candidate-cy3h7ynk/early0.directorpack) · [杯子工程](~/Documents/ZaojingReview/CinePhysics-1213/core/project/early/candidate-cy3h7ynk/early1.directorpack)

以两份 `copy-bJRbtJ` 为对照。两件道具各 52 帧，24 fps。相同机位下左列为原落空副本，右列为只追加手腕姿势键的版本。上排显示重开后采样的骨架与手部表面，下排同机位跟随原道具。红点是相交手部三角面的中心投影，遮挡时也会显示。正反两片各 104 帧，由实际 Unity 蒙皮和道具三角面在 CPU 重绘。

| 发生相交的部位 | 原帧段 | 相交三角面配对的逐帧合计 | 调整后该段最小间隙 |
|---|---|---|---|
| 罗盘和递出者右手套 | F3–8 | 175 → 0 | 0.441 毫米 |
| 杯和递出者右手套 | F6–7 | 24 → 0 | 0.256 毫米 |
| 杯和接收者左手露出的皮肤 | F20 | 16 → 0 | 0.389 毫米 |

整段四手对道具均未再检出相交。仅调整握持时，杯子 F29 两手之间仍有 143 对相交。另有下方可选的收手修正。按手腕子树占权重至少一半的顶点筛出手部，检查每个作品帧，未检查连续扫掠、袖口及全身。相交对数不能表示穿透深度。

## 另选收手避让

[正向原速](~/Documents/ZaojingReview/CinePhysics-1213/core/project/early/film-mtwwcs_9/front.mp4) · [反向原速](~/Documents/ZaojingReview/CinePhysics-1213/core/project/early/film-mtwwcs_9/back.mp4) · [局部半速](~/Documents/ZaojingReview/CinePhysics-1213/core/project/early/film-mtwwcs_9/slow.mp4) · [可编辑杯子副本](~/Documents/ZaojingReview/CinePhysics-1213/core/project/early/latecopy-c_2yyw8b/early1.directorpack) · [完整实测](~/Documents/ZaojingReview/CinePhysics-1213/core/project/early/lateaudit-ru_dvink/early1.json) · [逐帧计数](~/Documents/ZaojingReview/CinePhysics-1213/core/project/early/latecheck-9jgnkcop/surface-check.json)

两列都已处理握持穿插。右列另给接收手加一条可删的标准缓动姿势。先根据交接后实际相交最重的位置试手腕、前臂和上臂的三个局部轴，再在整段退手时间检查 12 个角度和权重组合。可写入的候选只允许改接收手腕。本次在本地 Y 轴用 −5°、权重 0.5、缓入 4 帧、停 1 帧、缓出 5 帧。F25 和 F34 权重为零。只有 F26–33 的接收手发生变化。

在私有 CPU Player 重新打开工程，逐帧记录四手、六组手间组合和道具。F29 递出方露出的手指与接收手皮肤相交由 143 对降至 0，最近间隙 0.512 毫米。接收方掌垫距握点 132.46 → 132.79 毫米，保持落空。52 帧均未测到手与手或手与道具相交。其余三手、持有者及道具位姿完全相同。F24 和 F35 至末帧的手臂读数保持原值，F35 起蒙皮顶点重开差最大 0.000731 毫米。倒序复采与正放一致。

仍需注意 F30 原动作有较快腕转。全段接收方最大单帧世界腕转 40.28° → 40.37°，相对前臂转角峰值 27.84° → 28.09°，最大弯腕 54.87° → 54.95°。两版逐帧对照，肘、腕、掌垫的最大位置差分别为 0.32、1.18 和 0.92 毫米。

从 [修正计划](~/Documents/ZaojingReview/CinePhysics-1213/core/project/early/latecopy-c_2yyw8b/early1.plan.json) 读取 `{source,copy,edits:[{actor,side,cueId,key}]}`。宿主校验输入包散列等于 `source` 后调用 `receiverPreview(doc, plan.edits)`，输入为已完成握持修正的文档。该函数只返回深拷贝，拒绝交接成功、改错演员、改手臂、越界和重复姿势。回退时恢复输入包。独立验证包的压缩器与工作台不同，因此重打包后应复核文档、附件和实际回读结果，用各自的文件散列做撤销保护。

## 握持修正的实测边界

[罗盘逐帧数据](~/Documents/ZaojingReview/CinePhysics-1213/core/project/early/audit-f1euzx4m/0.json) 和 [杯子逐帧数据](~/Documents/ZaojingReview/CinePhysics-1213/core/project/early/audit-f1euzx4m/1.json) 同时记录四手、六个手间组合、掌垫到原握点、肘弯、腕弯、世界腕转和相对前臂的转角。罗盘 F6 掌垫距 26.36 → 23.85 毫米，杯 F6 为 26.36 → 25.54 毫米。递出手前段肘几乎伸直，标定掌垫仍离原握点较远，实际最近接触处位于手套其他位置。

全段各手的单帧腕转、腕弯和肘弯峰值未改变。杯接方 F16–24 窗口的相对腕转峰值从 8.989° 增至 9.091°，腕弯变化峰值从 7.432° 增至 7.543°。手持道具最大位移罗盘 5.42 毫米、杯 2.21 毫米，对应最大转角 3.9°、1.3°。F24 起，包括 F36 松手以后，手臂读数和道具世界轨道逐帧保持原值。罗盘两次导入后的蒙皮顶点坐标在此段最多相差 0.000784 毫米，杯为 0。正反跳帧时，手臂、道具和握持归属完全一致。

## 求解与接线

从逐帧相交记录找受影响演员和连续帧段。对相交最多的一帧试手腕局部三个轴的正负旋转，在实际 Player 求解后检查三角面。选改动小的方向，再测试五档权重和完整的缓入缓出区间。候选要求原相交帧留出至少 0.25 毫米实测间隙，并且整个窗口无新增手与道具相交。这个阈值用于本次试验。找不到可行解时不生成副本。末端采用原生 `ActorPoseKey` 缓动，结束时间不越过交接帧。时间和姿态由输入给定，生成逻辑没有使用道具名称或固定作品帧。

方法参考 [Ho、Komura 与 Tai 的近身动作适配研究](https://www.research.ed.ac.uk/en/publications/spatial-relationship-preserving-character-motion-adaptation/)，在修正局部相交时检查其他参与者的相对关系。[ContactOpt 论文](https://openaccess.thecvf.com/content/CVPR2021/papers/Grady_ContactOpt_Optimizing_Contact_To_Improve_Grasps_CVPR_2021_paper.pdf)与[公开仓库](https://github.com/facebookresearch/contactopt)讨论了手和物体表面的接触质量。原文允许少量表面交叠模拟软组织，本次硬道具检查要求几何交叉计数为零。按 [TOCH](https://virtualhumans.mpi-inf.mpg.de/toch/) 强调的时序关系检查接触前后。本实现为有限候选实测，没有训练或运行这些论文的模型。

工作台只需读对应的 `early0.plan.json` 或 `early1.plan.json`。先用 `preview(doc, plan.edits)` 生成内存预览，确认后用 `await newCopy(originalBytes, plan)` 另存。撤销调用 `await undoCopy(currentBytes, originalBytes, plan)`。原件与副本有散列保护。若后续改编已经改变工程，则拒绝直接撤销，避免覆盖继续编辑的内容。

## 复现

环境与 [Player 采样说明](../player/README.md) 一致。以下命令从仓库根目录运行，已生成的目录名仅标识对应轮次。重跑时将参数换成上一轮输出目录名。CPU 逐项运行，新证据各自独立，保留原件。

```powershell
$p = "MapStudio/physics/core/project/early"
$env:TEMP = $env:TMP = $env:MAP_DIST = "$HOME/Documents/ZaojingReview/CinePhysics-1213/core/project/early"
python -B -X utf8 "$p/experiment.py"
python -B -X utf8 "$p/metrics.py" seed-x6wyjgk2
python -B -X utf8 "$p/refine.py" seed-x6wyjgk2
python -B -X utf8 "$p/verify.py" refine-x29vjci9
python -B -X utf8 "$p/audit.py" validation-06gibi7p
python -B -X utf8 "$p/replay.py" validation-06gibi7p
python -B -X utf8 "$p/views.py" replay-e8dp_dkn audit-f1euzx4m
python -B -X utf8 "$p/film.py" views-y9fdu8yp
node --single-threaded --test --test-isolation=none "$p/candidate.test.mjs"
```

四项 Node 测试已通过，覆盖两件工程的预览、写出、逐字节撤销、重复应用、错误演员、越过交接帧的姿势和失效的撤销请求。新建候选目录可通过 `EARLY_CANDIDATE` 指定。用于工作台的四组骨架见 [replay-e8dp_dkn](~/Documents/ZaojingReview/CinePhysics-1213/core/project/early/replay-e8dp_dkn)，文件名为 `0-before.json`、`0-after.json` 等，按 SDK 右手世界米存储。

另选收手修正时，继续运行下面一组。所有生成目录换用本轮新名称。测试新副本时用 `LATE_COPY` 和 `LATE_CHECK` 指定对应目录名。两份测试共七项通过。另有 [两版收手骨架](~/Documents/ZaojingReview/CinePhysics-1213/core/project/early/replay-s27dq7lk) 可供导入。

```powershell
python -B -X utf8 "$p/separate.py" candidate-cy3h7ynk audit-f1euzx4m
python -B -X utf8 "$p/withdraw.py" separate-vmi9_p70
python -B -X utf8 "$p/late_copy.py" withdraw-1wwt8jos
python -B -X utf8 "$p/late_audit.py" latecheck-9jgnkcop
python -B -X utf8 "$p/surface_check.py" latecheck-9jgnkcop lateaudit-ru_dvink
python -B -X utf8 "$p/replay.py" latecheck-9jgnkcop
python -B -X utf8 "$p/views.py" replay-s27dq7lk lateaudit-ru_dvink
python -B -X utf8 "$p/film.py" views-xfrqpate
node --single-threaded --test --test-isolation=none "$p/candidate.test.mjs" "$p/receiver.test.mjs"
```
