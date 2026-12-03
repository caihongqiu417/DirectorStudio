# 从外部动作到可编辑的双人戏

Windows 客户端的「表演 → 导入 BVH 动作」读入单副人形骨架。原件按 SHA-256 存在作品旁的 Motions 目录。不同角色可以共用一份原件和源侧映射，每个演员保留自己的动作段、骨骼设置和导演走位。骨架层级与数据通道在 [BvhClip.cs](../../../Assets/Runtime/BvhClip.cs)，源姿态到演员姿态的换算见 [ActorMotionRetarget.cs](../../../Assets/Runtime/ActorMotionRetarget.cs)。

《渡口的罗盘》使用原创关键帧手势、片场的黄铜罗盘与 pixiv 的两位演员。运行 `python -X utf8 Tools/Verification/Mocap/make_rehearsal.py` 可重新生成 BVH 及导演工程。动作文件在每个关节声明自己的通道顺序，长度使用源单位。导演工程的走位、道具和接点使用米。

## 验证骨骼与动作

从项目根目录运行 `./Tools/Verification/Mocap/check_format.ps1`。该脚本编译实际的解析器，检查反射 Z 后的旋转次序、末端偏移、非根位移、夹取端点、损坏帧数和已取消的读取。它会同时读取本地证据目录中存在的对照素材。可用 Blender 5.0.1 在后台运行 `blender -b --factory-startup --python-exit-code 1 -P Tools/Verification/Mocap/blender_reference.py` 复核原始层级和首尾帧。

格式对照使用 Wisconsin 课程中的 Example1 和 Assimp 的 CMU 01_01 测试文件。三份素材的关节总数为 70，各取首尾帧，共比较 140 个局部旋转。Blender 的导入脚本使用源关节声明的 Euler 顺序。客户端采用四元数保存及插值。跨演员播放、不同绑定姿势和身体层混合另用实际 Windows Player 验证。[BVH 格式与原始示例](https://research.cs.wisc.edu/graphics/Courses/cs-838-1999/Jeff/BVH.html) · [Assimp 测试文件](https://github.com/assimp/assimp/blob/master/test/models/BVH/01_01.bvh) · [CMU 数据来源与使用条款](https://mocap.cs.cmu.edu/) · [Blender BVH 手册](https://docs.blender.org/manual/en/latest/files/import_export/bvh.html)

真实作者素材的导入测试采用 100STYLE 的 Neutral\_FW。导演从空作品中添加演员，通过系统文件窗口选取原件，在 24 fps 时间线上使用源第 327 至 447 帧，并验证撤销、重做、另存和在独立缓存打开作品包。下载地址与 CC BY 4.0 说明由作者提供。随 Windows 客户端发行的是原创手势。[100STYLE，Ian Mason、Sebastian Starke、Taku Komura](https://www.ianxmason.com/100style/)

## 验证导演操作

[player_import.py](player_import.py) 操作独立窗口，从新工程导入、设映射并重新打开作品包。[check_cut_window.py](check_cut_window.py) 点击两个真实切点，拖动划像分界并比较两侧的实际像素，将切后一帧存为参考，再按工程中的 SHA-256 校验图片。[check_handoff_window.py](check_handoff_window.py) 点选交接位置，测试手臂够得到和超出可达范围时的持有人，再保存、撤销和重做。[compass_package.py](compass_package.py) 复查罗盘、参考图和外部动作的作品包收发。

从收件人另存后的工程导出「三镜连续排演.mp4」。在项目根目录运行 `python -X utf8 Tools/Verification/Mocap/check_film.py <作品包验收目录>`，将视频帧数、帧率、路径追踪日志与原工程逐项核对，并用 FFmpeg 完整解码一次。结果写在同目录的「成片逐帧复核.json」。

窗口验证使用独立用户缓存和工程副本。对着给定数据的骨点、实拍和两份保存结果判断功能；手部网格的观感仍应在具体演员和镜头下检查。
