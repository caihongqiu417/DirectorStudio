# Windows 电影渲染器

在普通导演工作台里打开作品，进入「镜头」，展开「HDRP 路径追踪出片」，先试拍当前帧，再选择整段。工作台把当前编辑内容存成独立快照；切换机位、灯色、演员或特效后，另一次试拍使用新的快照。每次出片保留连续 PNG，普通工作台可把整段交给 Windows Media Foundation 编码成无声 MP4。

渲染组件目录为客户端旁的 `Film/DirectorFilm.exe`。轻量编辑客户端与 HDRP 渲染器分进程，可各自发布。用户机器需要支持 Direct3D 12 硬件光追的 Windows 显卡、驱动和可用显存。发生显卡不支持、打开工程失败、磁盘写入失败或取消时，可查看任务目录中的 worker.log、原帧/progress.json 和原帧/report.json。

## 帧与光追取样

`DirectorFilmWorker.StartFrame` 调用 SDK 的 `EvaluateExportFrame(t)`，从作品的 24 fps 时间轴一次求出地形变化、走位、蒙皮、受击、技能和导演镜头。`FilmMaterials.Prepare` 为该时刻准备光线实际相交的表面、当期技能能量带和布景灯。HDRP `BeginRecording(samples, 0)` 中的快门间隔为零，同一张电影帧的多条路径看到同一时刻。完成后读取真实相机的 HDRP 积分计数和颜色，再把工作台时钟移到下一张。版本固定在 Unity 6000.2.6f2 / HDRP 17.2.0，每次升级要复核只读积分计数字段和着色器行为。[Unity 动画序列与多帧累积](https://docs.unity3d.com/Packages/com.unity.render-pipelines.high-definition@17.2/manual/rendering-combine-animation-sequences-in-script.html) · [HDRP 路径追踪限制](https://docs.unity3d.com/Packages/com.unity.render-pipelines.high-definition@17.2/manual/path-tracing-limitations.html)

角色保留实际网格、骨骼与动画，Standard 材质适配颜色/贴图、法线、金属度、光滑度和裁切。地表底色使用 SDK 现有着色函数在每张电影帧烘为 1024×1024，人物、路面和地形的相对位置来自同一作品。布景灯的颜色、开启状态、方向与范围跟随现场，方向光亮度倍数换算为每单位 10,000 lux，点光源和聚光灯为每单位 1,600 lm；摄影曝光固定 EV 10。这是本渲染器选择的工作标尺。已启用的全景转为每脸 256×256 的 HDRP 光照天空，原画旋转和增益随图读取。技能带从同一程序网格的中心线、切线和宽度展开成可被光线命中的带面。

转入 HDRP 会改变原片观感。能量带用平均发光色，未复刻加法软边；程序合并构件用平均顶点色。材质的自定义散射、发丝、皮肤、半透明、原预览的光照曲线以及某些程序叶片/道路着色需要专门适配。通用粒子、线和拖尾渲染器遇到时会记录类型。单帧多次取样可减小噪点；当前实现锁住单帧姿态，未做快门期间运动模糊或跨帧降噪。

电影相机读取导演镜头随时间求出的位姿（含滚转）和垂直视场。视场随作者的焦距变化；作品格式目前没有逐镜头光圈、焦点距离或自动拉焦轨道。

## 作品与素材

`.director.json` 保存场景、时间线及引用的素材 ID，导入的参考图和全景也可内嵌在作品中。模型、完整动作库和自定义着色器仍然是 Player 资源。独立渲染进程能发现自己随包携带的 Einar、四个基础外观、地编模型和运行时生成的几何。另一个游戏在前台调用 `RegisterAppearance` 或 `RegisterPlacementPrefab` 的注册表只存在于那个进程。制作者需要把同一套有权发行的 prefab、贴图、动作、骨架、稳定 ID 与依赖打入电影组件，并在打开工程前以相同 ID 注册。自定义着色器需要 HDRP 兼容实现或明确的材质转换。仅复制一份工程 JSON 无法传送这些资源。公开验证项目使用两套随包的真实作者工程。

## 构建和复现

要给额外宿主出片，可向构建脚本传入 `--content D:/Project/FilmInputs`。保留 Unity 的原始 `.meta` 和传递依赖。在该目录的 `Resources/DirectorCastProfiles` 放带对应 appearanceId 的 CastAppearance，`Resources/DirectorFilmPlacements` 放静态 prefab，prefab 名称与放置或体块模型的稳定 ID 一致。worker 在打开作品前注册这些素材。着色器作者可将 HDRP/Lit 直接设到模型上，其他材质需要在 FilmMaterials 中适配。遇到未登记的演员外观、摆件或体块模型时，worker 返回缺少的具体 ID。

已用单独构建的 Win64 组件验证这个开发者入口。第一项测试从外部目录导入白色 OBJ 拱门和另一个 ID 的 Einar 演员配置，分别渲染镜头前的拱门及移开后的场景。第二项导入 Khronos Fox 的独立四足骨架、模型、贴图和原作动作，三个单独渲染进程在作品的第 4、11、23 帧都画出了狐狸，读取的蒙皮顶点间距也随步态变化。两个测试均保留原版组件缺少自定义资源时的对照。自定义着色器、专属技能插件和四足接触 IK 仍需另行适配与验证。[拱门与输入哈希](../../Examples/Verification/FilmOutput/custom-content.json) · [狐狸骨架与复现步骤](ExternalRig/README.md)

在本 SDK 根目录运行。Unity 需要 Windows Player 构建支持。编译脚本为独立宿主生成所需资源与 HDRP 配置，并直接引用同一目录下的 SDK。

~~~powershell
python Tools/FilmWorker/build.py --unity D:/ProgramFiles/Unity6.2/Editor/Unity.exe --work C:/DirectorRelease/DirectorFilmWorker
python Tools/FilmWorker/verify.py --exe C:/DirectorRelease/DirectorFilmWorker/Film/DirectorFilm.exe --out C:/DirectorRelease/DirectorFilmWorker/Review
python Tools/FilmWorker/verify_content.py --unity D:/ProgramFiles/Unity6.2/Editor/Unity.exe --work C:/DirectorRelease/DirectorFilmWorker --out C:/DirectorRelease/DirectorFilmCatalogTest
~~~

命令行宿主使用 `DirectorFilm.exe -batchmode -force-d3d12 -film-job <job.json> -logFile <worker.log>`。每次使用新输出目录，协议示例：

~~~json
{
  "project": "C:/作品/排演.director.json",
  "output": "C:/出片/排演01/原帧",
  "width": 960,
  "height": 540,
  "fps": 24,
  "firstFrame": 48,
  "frameCount": 24,
  "samples": 32
}
~~~

示例在作品第 2 秒开始，首张输出 `000000.png`，末张 `000023.png`。`progress.json` 以原子替换更新 `state/done/total/message`，`report.json` 留下每帧时刻、相机、角色手部和根节点位置、启用灯数、技能三角数及实际积分计数。写入 `cancel.request` 可在两次 GPU 提交之间取消。退出码 0 表示所有帧成功，2 表示失败，3 表示已取消。复测脚本还验证两份真实作者工程、撤销出片以及无效工程，保留各次回执和图像。
