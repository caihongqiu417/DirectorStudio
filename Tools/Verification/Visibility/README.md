# 摄影机里实际看到的道具面积

在道具属性顶部点「测量道具在镜头里的可见度」。可见面积对应青色像素，被片场另一个表面挡住的部分为橙色。百分比的分母是同一画框内单独拍摄该道具得到的投影。读数旁会列出道具触及的画框边缘，便于分辨遮挡和构图裁切。

[MeasurePropVisibility](../../../Assets/Runtime/PropVisibility.cs) 使用同一摄影机、原材质与当前骨骼姿态拍摄整个片场和所选道具。[深度比较着色器](../../../Assets/Resources/PathTracing/PropDepthCoverage.shader) 在对应像素比较两份深度。普通模型、蒙皮角色及裁切材质可实际遮挡道具。透明材质是否写深度取决于材质本身，透射率、粒子亮度与镜头景深需看成片。测量指定帧后会还原原帧、对象层级和相机。

在项目根目录运行 `python -X utf8 Tools/Verification/Visibility/check_visibility.py Build/Windows/DirectorStudio.exe Evidence/VisibilityRecheck` 生成无遮挡、部分遮挡、完全遮挡、出画及画框边缘的独立检具。用 `--scene` 可追加要实测的罗盘工程。正常窗口的保存和指定帧复查见 [check_window.py](check_window.py)。

07 的《渡口的罗盘》采用 768 × 432 检查收手动作。旧尾镜第 82 帧有 200 / 2669 个投影像素可见。给接收者写入腰前收手姿势并改机位后，同帧为 2416 / 3493。前一镜两人的手挡住部分盘面符合递交动作，导演可按镜头目的决定应露出多少。
