# 导演片场创作套件

[下载 Windows x64 包](https://github.com/caihongqiu417/DirectorStudio/releases/download/director-studio-environment-20261214/DirectorStudio-Environment-win-x64.zip) · [试玩与编辑实录](DirectorStudio-Play.mp4) · [四模块工程](showcase/Mountain.directorproject) · [55 项能力与源码](COVERAGE.md) · [发布页](https://github.com/caihongqiu417/DirectorStudio/releases/tag/director-studio-environment-20261214)

将 ZIP 完整解压到可写目录，双击 **Play.cmd** 直接进入山驿。双击 **Start.cmd** 进入创作。保持启动窗口开启，结束使用时关闭窗口。推荐使用支持 WebGL 2 的新版 Chrome 或 Edge。

### 放入角色后试走

按 F5 进入当前地图。WASD 行走，Shift 跑，F 跳。按 G 调整天气、风向、地面和人物姿态响应。可以选「使用当前位置」作为本图出生点，选择「预览试走」后按 R 检查。采用后按 Esc 返回，Ctrl+S 存盘。未采用的预览按 Esc 放弃，再按一次返回。人物与同伴都能留下足迹，技能从真实释放和命中事件驱动环境。

[冰面工程](showcase/Environment.directorproject) · [海岸工程](showcase/Shore.directorproject) · [环境实录](https://github.com/caihongqiu417/DirectorStudio/releases/download/director-studio-environment-20261214/Environment.mp4) · [接入与复验](ENVIRONMENT.md) · [Unity 环境规则](UnityProject/ENVIRONMENT.md)

### 第一次试玩

1. 按 E 听角色对白，反复按 E 推进。用 WASD 移动，拖动鼠标环视，滚轮调节远近。
2. 数字键 1 到 9 或点击图标选一招。空格从第一招开始沿技能蓝图接招。Q 切换锁定和自由瞄准。交谈并两次命中后，画面会显示同伴受力移动的距离。Tab 互换角色并重置，R 从头试玩。
3. 按 Esc 回到创作。进入技能编辑，展开第一段，点近战范围节点。把 1.65 米改成 0.5 米，预览后点「采用」。按 F5，在原来的站位按 1。缩小范围会落空，恢复 1.65 米会命中。
4. 在工程标题处改名，按 Ctrl+S 保存。将下载的 `.directorproject` 拖到 **Play.cmd** 上可直接玩。对方需要同版便携包，文件可在「打开」中继续编辑。示例和编辑器都在本机运行。

试玩复用当前地图的渲染、通行区域和地面高度。换角切换操控对象，角色由技能角色模型和 NPC 工程第二个角色呈现。对白来自已保存的分镜与配音。对方会转身、跟随和受击。技能由 WASM 求解，判定按技能范围。地面路线限制移动和击退，遮挡用地图平面通行检测，不涵盖所有装饰物或空中轨迹。命中后 Rapier 计算水平响应，质量与阻尼的来源可悬停查看左上角任务。影片展示的是这套双人切磋规则，宿主可另写目标、输入、行为和三维遮挡检测。

未打开某个模块时保留其原生文件。缺少 NPC、技能或柔性道具时，试玩临时借用示例并在界面提示，保存不会把这些临时素材写回。编辑器仍保留预览，待采用或放弃后才能保存、替换和试玩。整个工程使用 `director-studio/project@1`，可包含四个原始文件、一份独立物理镜头和最多 64 KiB 的环境设置。帧率供宿主读取，原作采样率保持不变。每个文件均有长度和 CRC32 校验，工程数据上限 512 MiB。

便携包包含 Node.js 24.13.0、编译结果、运行依赖和源码。打开已有作品、手工编辑、预录对白和物理示例均可离线使用。模型推理、重新合成语音及神经预览需按模块文档另行配置。包中不含用户账户、API 密钥、外部服务或大语言模型权重。开发和重新编译请使用源码安装方式。

## 从 GitHub 只取这套工具

准备 Git、Node.js 22.16 以上及 npm。以下步骤跳过 Unity 主工程，仅取这些工具及其资源。首次安装需能访问 npm。已安装的开发目录可直接运行末行，源码变动后重建。

```sh
git clone --filter=blob:none --sparse -b main https://github.com/caihongqiu417/DirectorStudio.git
cd DirectorStudio
git sparse-checkout set MapStudio NpcSandbox SkillStudio StudioBridge StudioKit
node StudioKit/launch.mjs --setup --build-only
node StudioKit/launch.mjs
```

从源码直接试玩可执行 `node StudioKit/launch.mjs --play`，或执行 `node StudioKit/launch.mjs --play StudioKit/showcase/Mountain.directorproject`。

服务只监听 127.0.0.1。默认主页端口 47950，造境 47960，月桥 47972，星织 48937。端口被占用时新进程使用空闲端口。浏览器存储按端口隔离，切换前请下载工程。服务器上可加 `--no-browser`，只检查启动可加 `--check`。

## 先打开一份可以修改的作品

下表时间对应[独立工作台原速剪辑](DirectorStudio.mp4)。以下文件都在 [showcase](showcase) 中。

| 影片位置 | 入口和工程 | 可直接复核的操作 |
| --- | --- | --- |
| 00:03 | [造境](../MapStudio/README.md) · [山路来信](showcase/mountain.zaojing) | 打开工程，确认后在门前和背后机位间切换，走进驿站。选择茶桌移动，检查油灯跟随。 |
| 01:03 | [月桥](../NpcSandbox/README.md) · [钟响之后](showcase/performance.npc.json) | 载入含原声的工程，播放、检查分镜、改动作和间距。 |
| 01:33 | [场景物理](../MapStudio/physics/README.md) · [帘幕与绳索](showcase/reopened.json) | 从柔性道具排练打开副本，对照修改前后，确认再保存。片中其他物理视图是 CPU 代理模拟回放。 |
| 02:21 | [星织](../SkillStudio/README.md) · [命中](showcase/impact.skillproject) · [落空](showcase/miss.skillproject) | 对照目标位置，逐帧看接触，切换全身和演出机位。 |

## 嵌入项目

下载[统一 SDK](https://github.com/caihongqiu417/DirectorStudio/releases/download/director-studio-environment-20261214/director-studio-sdk-0.2.0.tgz) 或使用便携包里的 `StudioKit/sdk/director-studio-sdk-0.2.0.tgz`，在自己的项目里执行以下命令。

```sh
npm install ./director-studio-sdk-0.2.0.tgz
node node_modules/@director-studio/sdk/examples/rehearsal.mjs
```

[SDK 指南](sdk/README.md)说明如何读取统一工程、绑定角色和采样。浏览器联动见 [player.js](player.js)，工程保存见 [workspace.js](workspace.js)，Unity 2022.3.62f3c1 独立工程见 [UnityProject](UnityProject/README.md)。Unity 示例演示引擎接入，完整试玩使用浏览器。请保留素材作者、许可证和第三方 NOTICE。

如仅需单模块，源码构建后也可分开打包。

```sh
npm pack ./MapStudio
npm pack ./NpcSandbox
npm pack ./MapStudio/physics
npm pack ./SkillStudio/dist/sdk-package
```

| 模块 | 包名 | 接入入口 |
| --- | --- | --- |
| 地图 | `@director-studio/world-sdk` | [Session、编译与交换](../MapStudio/docs/SDK接入示例.md) · [引擎接入](../MapStudio/docs/跨引擎.md) |
| NPC | `npc-stage` | [按音频时钟驱动 Stage 和引擎适配器](../NpcSandbox/docs/Install.md) |
| 物理 | `@director-studio/scene-physics` | [六套系统和检查点回放](../MapStudio/physics/README.md) |
| 技能 | `@skillstudio/sdk` | [WASM 运行时和宿主示例](../SkillStudio/README.md) · [角色接入](../SkillStudio/FIGHTER.md) |

### 在同一时钟下接戏

[驿站示例](example/README.md) 从石路和导航点生成走位，NPC 排练驱动握点，物理 SDK 解算绳索。镜头物理工作台可按 30 fps 回放 176 帧的双人牵绳。进入 MapStudio 执行下面的命令可生成新的独立副本。第二个命令从已有工程取材，输出目录须不存在。

```sh
node --import tsx --test ../StudioKit/example/index.test.mts
node --import tsx ../StudioKit/example/index.mts ../rehearsal ../StudioKit/showcase
```

[地图、NPC 和技能联调](../StudioBridge/README.md) 使用同一批演员标识和作品时钟，复核换位后命中与落空。两份示例展示不同的接线方式。宿主仍须负责角色绑定、渲染、镜头及玩法逻辑。公共空间用右手系、Y 向上、米和秒，帧从 0 开始。朝向和四元数转换见各引擎适配器。

## 复验

源码安装完成后在仓库根目录执行。可选素材包清单由 `PACK_OUTPUT` 指定。精简检出不含 Unity 工程里的 BVH 和交接工程，物理测试会报告跳过 5 项。

```sh
node StudioKit/launch.mjs --check
node --test StudioKit/sdk/project.test.mjs StudioKit/sdk/play.test.mjs
node StudioKit/sdk/verify.mjs --browser
node StudioKit/player.test.mjs ../review-player
node StudioKit/workspace.test.mjs ../review-editor
node StudioBridge/check.mjs
npm test --prefix MapStudio/physics
npm run demo --prefix MapStudio/physics
```

验收片使用实际工作台录像、按作品帧率缓存的动作和物理模拟，剪掉等待时段。月桥沿用工程配音。原始样例和录制入口见 [造境](../MapStudio/tests/journey.mjs)、[月桥](../NpcSandbox/review)、[物理](../MapStudio/physics/cloth)、[星织](../SkillStudio/tests/impact-reel.mjs)。本轮未复验所有第三方引擎版本和可选在线模型。
