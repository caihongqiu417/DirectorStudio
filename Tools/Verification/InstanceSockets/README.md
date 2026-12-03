# 实例接点的独立 Windows 验证

用 Unity 6000.2.6f2 复制一份导演片场工程（Assets、Packages、ProjectSettings）。把本目录的 InstanceSocketProbe.cs 放到副本 Assets/Runtime。用工程的 DirectorBuild.Windows 构建 Windows Player；测试用组件只在带下述参数时工作。需要隔离草稿及缓存时，将私有副本 DirectorBuild.Windows 中的 PlayerSettings.companyName 设为 Director Studio QA。

将本目录的 InclinedTable.glb 复制到一个空输出目录。它是本项目原创的倾斜桌面检具，1,360 字节，模型内没有预设接点。使用 PowerShell 运行刚构建的播放器。

```powershell
$env:DIRECTOR_SOCKET_PROOF = "C:/QA/InstanceSockets"
& "C:/QA/DirectorStudio/Build/Windows/DirectorStudio.exe" --instance-socket-qa -logFile "$env:DIRECTOR_SOCKET_PROOF/player.log" | Out-Null
Get-Content "$env:DIRECTOR_SOCKET_PROOF/measurements.json"
```

脚本从空作品加入演员、可替换的木窗和倾斜桌面。它用真实道具三角面标记 Sill，求演员右手 IK，再替换为无接点 GLB、重标、撤销、重做、显式补回缺失的同名键，测试新增侧面拼口，最后经保存及打开入口复查掌心。输出日志中可找 INSTANCE_SOCKET_PASS，输出目录保留可编辑的 InstanceSocketStudy.director、Models/、实拍 PNG 与测量 JSON。普通发行版可直接打开输出的作品。

桌面实际点取只针对当前道具上所选方向首先击中的网格三角面。透明贴图的镂空区域仍属于原三角面，蒙皮骨骼及逐帧变形表面的跟踪需另外设置。测试项目的掌心点是绑定中求值的掌心标记，其误差不度量整只手所有指尖的贴合程度。
