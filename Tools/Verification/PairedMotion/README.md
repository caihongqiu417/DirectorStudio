# 双人同期动捕

在「演员 → 表演」打开双人同期动捕，选搭档和片库中的交谈或握手，可选择将原始走位写成角色路径。两人的身体轨保留各自的源片段、朝向与起始采样；已有手工走位时可单独保留。自选两份 BVH 也经由同一入口。

在工程根目录运行 `python -X utf8 Tools/Verification/PairedMotion/verify.py`。Windows Player 在 Einar 与旅行装 Sintel 上重放 24 fps 的交谈，在 Einar 和骑士上重放 30 fps 的握手。交谈 418 帧，分别写入 35 和 47 个走位键；握手 77 帧，写入 18 和 21 个。测试检查两位演员的关节转动、倒拖、撤销重做和保存重开。示例两人的原始记录、角色编号、来源和许可随片库清单保存。[同期片库](../../../Assets/StreamingAssets/Examples/Motions/paired.json)
