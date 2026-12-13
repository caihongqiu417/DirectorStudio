# 导演片场创作套件

[下载 Windows x64 便携包](https://github.com/caihongqiu417/DirectorStudio/releases/download/director-studio-kit-20261213/DirectorStudio-Kit-win-x64.zip) · [观看 2 分 51 秒原速剪辑](DirectorStudio.mp4) · [打开发布页](https://github.com/caihongqiu417/DirectorStudio/releases/tag/director-studio-kit-20261213)

将 ZIP 完整解压到可写目录，例如 `C:\DirectorKit`，双击 **Start.cmd**。保持启动窗口开启。首页可进入造境、月桥、场景物理的柔性道具排练及星织。下方可以播放或拖动驿站示例。关闭启动窗口停止服务。推荐使用支持 WebGL 2 的新版 Chrome 或 Edge。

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

服务只监听 127.0.0.1。默认主页端口 47950，造境 47960，月桥 47972，星织 48937。端口被占用时新进程使用空闲端口。浏览器存储按端口隔离，切换前请下载工程。服务器上可加 `--no-browser`，只检查启动可加 `--check`。

## 先打开一份可以修改的作品

以下文件都在 [showcase](showcase) 中。建议将自己的修改另存为新文件。

| 影片位置 | 入口和工程 | 可直接复核的操作 |
| --- | --- | --- |
| 00:03 | [造境](../MapStudio/README.md) · [山路来信](showcase/mountain.zaojing) | 打开工程，确认后在门前和背后机位间切换，走进驿站。选择茶桌移动，检查油灯跟随。 |
| 01:03 | [月桥](../NpcSandbox/README.md) · [钟响之后](showcase/performance.npc.json) | 载入含原声的工程，播放、检查分镜、改动作和间距。 |
| 01:33 | [场景物理](../MapStudio/physics/README.md) · [帘幕与绳索](showcase/reopened.json) | 从柔性道具排练打开副本，对照修改前后，确认再保存。片中其他物理视图是 CPU 代理模拟回放。 |
| 02:21 | [星织](../SkillStudio/README.md) · [命中](showcase/impact.skillproject) · [落空](showcase/miss.skillproject) | 对照目标位置，逐帧看接触，切换全身和演出机位。 |

## 嵌入项目

每个 SDK 都能独立安装。在上面构建完成后，从仓库根目录逐个执行需要的命令，在自己的项目中用 `npm install <生成的 tgz 文件路径>` 安装。随包保留素材作者、许可证和第三方 NOTICE。游戏引擎适配示例由宿主编译，安装 Node 包不会自动改动 Unity 或 Unreal 项目。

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

[驿站示例](example/README.md) 从石路和导航点生成走位，NPC 排练驱动握点，物理 SDK 解算绳索。首页按 30 fps 回放该例的 176 帧采样，显示的是简化握点和绳形。进入 MapStudio 执行下面的命令可生成新的独立副本。第二个命令从已有工程取材，输出目录须不存在。

```sh
node --import tsx --test ../StudioKit/example/index.test.mts
node --import tsx ../StudioKit/example/index.mts ../rehearsal ../StudioKit/showcase
```

[地图、NPC 和技能联调](../StudioBridge/README.md) 使用同一批演员标识和作品时钟，复核换位后命中与落空。两份示例展示不同的接线方式。宿主仍须负责角色绑定、渲染、镜头及玩法逻辑。公共空间用右手系、Y 向上、米和秒，帧从 0 开始。朝向和四元数转换见各引擎适配器。

## 复验

源码安装完成后在仓库根目录执行。可选素材包清单由 `PACK_OUTPUT` 指定。精简检出不含 Unity 工程里的 BVH 和交接工程，物理测试会报告跳过 5 项。

```sh
node StudioKit/launch.mjs --check
node StudioBridge/check.mjs
npm test --prefix MapStudio/physics
npm run demo --prefix MapStudio/physics
```

验收片使用实际工作台录像、按作品帧率缓存的动作和物理模拟，剪掉等待时段。月桥沿用工程配音。原始样例和录制入口见 [造境](../MapStudio/tests/journey.mjs)、[月桥](../NpcSandbox/review)、[物理](../MapStudio/physics/cloth)、[星织](../SkillStudio/tests/impact-reel.mjs)。本轮未复验所有第三方引擎版本和可选在线模型。
