# 从空片场排出两人的攻守

在 Windows 客户端新建空工程，添加两位演员，在「双人战斗 · 技能」选发起方与接招方。将远程施法排入时间线，跳至接触，再点「从起势到接触拍横移镜头」。把播放头移到下一次起势的位置，交换攻守，继续排第二次。关闭客户端，重新打开保存的作品；两段的演员、起点和镜头曲线都能继续改。

从工程根目录先运行 `./Tools/Build.ps1`，再执行下面两个检查。测试使用自己的素材缓存和窗口。

```powershell
python -X utf8 Tools/Verification/CombatFromBlank/verify_window.py Build/Windows/DirectorStudio.exe
python -X utf8 Tools/Verification/CombatFromBlank/verify.py
```

第一项用鼠标操作未修改的正式工作台，测试窗口为 1280×800。它在角色库里选 Einar 和旅行装 Sintel，拖动发出帧并撤销，把两人的位置互换为发起方与接招方，写入两键横移和两段交锋。实际保存的事件与可执行程序集摘要在 `Evidence/CombatFromBlank/工作台/正式窗口复测.json`。

第二项在带探针的 Windows Player 调用相同的编排命令。两名骑士从独立动作素材开始，分别通过远程技能和接近后的反击命中。发射后将目标移开，检查受击权重归零；撤销走位后再查原命中。保存打开、作品包 CRC，以及四个动作引用对应的 BVH 附件均有断言。输出小场景也随发行包提供。[从零编排·双人攻守](../../Guide/练习作品/从零编排·双人攻守.directorpack)

这两项验证覆盖编辑和场景求值。首次使用时间由真实玩家试用记录，电影级表演与画质由连续镜头评审。[总目标与评审条件](../../Guide/方案/导演片场交付计划.pdf)
