# 导演怎样把俯视原稿放到舞台上

在 Windows 工作台点「新建 → 地图 → 场景 → 选俯视图」，选一张有已知尺寸的俯视稿。默认让图片长边占满舞台宽度。点「图幅与标尺」可以输入长边米数，也可以打开「用图中两点标尺」，在原图点一个起点、一个终点，填写实际距离，点「采用标尺」。接着在小平面图点一下图心该放的位置，观察导演视口里的黄框，点「用这张图生成地形」。[原始横图](Examples/Verification/MapAspect/横幅.png) · [原始竖图](Examples/Verification/MapAspect/竖幅.png)

下面是同一张 1024 × 512 原稿，在 24 米舞台生成后的两次真实窗口截图。图上水池两个方向都宽 192 像素。0.2.0 沿舞台两轴各拉满一遍，0.2.1 用长边定尺。地表类别格给出的新版水池直径为 4.50 × 4.50 米。从实际窗口的四个舞台角校正透视，再量可见水面边界，读到约 4.50 × 4.53 米。后一组数还会受边缘混合、透视校正与屏幕像素取样影响。

| 0.2.0 平铺 | 0.2.1 保持原图比例 |
|---|---|
| ![旧客户端横图生成的窄长水池](Examples/Verification/MapFootprint/Landscape-0.2.0.png) | ![新版客户端横图生成的圆池](Examples/Verification/MapFootprint/Landscape-0.2.1.png) |

**用已有场地排戏。** 沿岸已有一条路，想在路旁放一块新图时，先在平面图定位覆盖框。框外保留上次的底格。框内若有作者另外画的高地、路线或摆件，仍可从各自的面板编辑。应用后可以在本次编辑中点「撤销」，点「保存工程」则会把当前图幅写回作品。旧工程保存的横图会沿用原比例，导演主动选择「保持原图比例」并应用后才会重标。

**从 SDK 用相同的标尺。** `MapWorkbench.ImportReferencePng` 导入新图，并以舞台宽度作为长边。`SetReferenceFootprint(true, 16f, new Vector2(2f, -1f))` 把图的长边改为 16 米，图心向舞台 X 正向移 2 米、向 Z 负向移 1 米。也可以调用 `CalibrateReferenceDistance`，传入左下角为原点的两个源图 UV 和它们之间的米数。两个点重合、坐标出界或距离无效时返回 `false`。相同文件改名后重新导入仍保有源图标注，同名不同文件可以重新标注。[正式调用入口](Packages/com.cinematic.director/Runtime/Map/MapWorkbench.Reference.cs)

在「图幅与标尺」中采用的两端与原始距离会随工程保存。重开后展开它，可以看到当时量的是哪两个点，以及按当前图幅算出的距离。当前俯视图可以继续标定，之前的底图保留为舞台格；多方向的透视稿保存在另一个「多视图参考板」里。

当前分类网格在 24 米舞台上的步长是 0.375 米。路线、桥面和物件保留自己的米制数据，可用来补充分类格难以表现的细部。「画路线」「改地形」「放物件」中的小图统一显示已应用的舞台地表。实际演员测量检验的是根节点与承重面，鞋底蒙皮需要另外复看。从探针中移开路障后，两名骑士沿相反方向走过原图边界，各取了 73 帧，重新打开同一作品又取了一遍。[导演编辑与双向路测](Examples/Verification/MapFootprint/author.json) · [重开回执](Examples/Verification/MapFootprint/reopen.json) · [复测方法](Tools/VerifyMapFootprint/README.md)

## 同一段六人群戏换一处场地

在工作台打开《六人群戏》，保存一个空场对照。给第二份排演导入双池原稿，在「地图」生成地形，再从时间线右侧点「录制排演」。两部影片都由 Windows 客户端逐帧输出，960 × 540、24 fps、各 181 帧。比较保存的完整工程，只有作品名和地图有差异。六名演员的走位、对手、出招时机和摄影机关键帧均相同。可以把工程放进客户端的 `Projects` 文件夹，从「打开」继续改。[双池可编辑工程](Examples/TwinPoolsEnsemble.director.json) · [空场原速影片](Examples/Verification/MapFootprint/EnsembleControl.mp4) · [双池原速影片](Examples/TwinPoolsEnsemble.mp4)

原速播放双池版时，两处起步像踩在水面上。按 24 fps 回查六人的走位根节点，在 1,086 次查询中，甲组 1 的第 0 至 6 帧、乙组 3 的第 0 至 43 帧确实处于无支撑的水面。打开另一份工程，在「地图 → 场景 → 调整图上各区域的用途」点蓝色色块，将「水面」改为「浅滩」，点击「用这张图生成地形」并重录。原先的 51 次查询现在全部落在有支撑的浅滩。三份工程的走位、技能、灯光和摄影机关键帧相同，浅滩版另保存了工作视口当时的位置。这项修改表达的是导演希望那里可以涉水；片中仍缺专门的涉水步态、靴底接触和水花。[浅滩对照工程](Examples/Verification/MapFootprint/EnsembleShallows.director.json) · [浅滩原速影片](Examples/Verification/MapFootprint/EnsembleShallows.mp4) · [三次录制与逐演员结果](Examples/Verification/MapFootprint/ensemble-transfer.json)

## 双池步道的标尺与沿岸走位

若只想改变一处岸边，可以在「改地形」里圈出要改的范围，输入「圈内变浅滩」，看预览后应用。实际试验圈中了 64 × 64 地形格中的 49 格。保存后仅地图的区域列表增加一块浅滩，原来的道路、演员走位和其他区域逐项相同；在同次编辑撤销并保存，地图全部字段恢复。本版这个命令走客户端的本地词表。[前后窗口、撤销与字段对照](Examples/Verification/MapFootprint/LocalIntent/README.md)

随包的《双池步道》由导演从普通客户端创建。两枚池心之间标为 10 米，图幅长宽为 17.89 × 8.94 米，图心偏离舞台中心。打开「图幅与标尺 → 用图中两点标尺」，可以在原图上重新看到当时选的两点。沿岸步道长 11.97 米，从两个方向测试都能到达。工程还留有两段可改的演员走位、一个路标和一盏灯。可以拖动路线控制点或移走路标，再复测哪一方向能通行。[工程](Examples/MeasuredWalk.director.json) · [原始双池图](Examples/Verification/MapFootprint/错位双池.png) · [重开后的标尺实拍](Examples/Verification/MapFootprint/MeasuredWalk-ruler.png) · [双向路测](Examples/Verification/MapFootprint/MeasuredWalk-route.json) · [第一次试走影片](Examples/Verification/MapFootprint/MeasuredWalk-first.mp4) · [反向试走影片](Examples/Verification/MapFootprint/MeasuredWalk-second.mp4)
