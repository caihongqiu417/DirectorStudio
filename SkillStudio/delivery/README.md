# Windows 便携版

解压后直接运行 SkillStudio.exe。用户电脑需要 Windows x64、.NET Framework 4.8、WebView2 Evergreen 和支持 WebGL 2 的显卡。打包工作台的电脑还需要 PowerShell 7、可验证发布签名的 x64 Node.js 22.16+、npm 和 .NET Framework 的 csc.exe。分发包内的本地服务自带 Node，用户不需要 npm、浏览器扩展、Python、ffmpeg 或游戏引擎。

## 构建与自检

在 SkillStudio 目录下执行以下命令。第一条用于首次安装开发依赖。已有依赖时从第二条开始。

```powershell
npm ci
npm run build
pwsh -File delivery/pack.ps1
```

脚本使用最新 dist、public 和 server，按时间在「文档」的 SkillStudioDev/portable 下新建构建目录。可用 `-Output C:/其他路径` 设置输出根目录。最终交付文件为 SkillStudio-Windows-x64.zip，解压验证副本、测试数据和缓存均在压缩包外。工作台源码修改以后要重新构建。打包器不会修改业务代码或模型文件。

打包时会用本次构建的 projectSchema 校验 `examples/*.skillproject`，通过后将文件原样复制至「示例工程」。该目录只放可公开的样例。自检解压后会逐个读取工程并核对格式及技能列表。玩家可通过「打开工程」打开 .skillproject 和 .skillpack，或者用「录像」单独导出带声音的 MP4 或 WebM。可用的编码器取决于设备和 WebView2 运行库。

已有压缩包可以单独复验。

```powershell
pwsh -File delivery/test-portable.ps1 -Zip C:/交付/SkillStudio-Windows-x64.zip
```

自检会解压至新的中文带空格路径，移除子进程的开发 PATH、NODE_PATH、NODE_OPTIONS 和模型环境变量，使用临时 WebView2 用户目录。它从空工程手工创建技能，采用预览，验证第 41 帧的工作台画布和飞行体，再通过真实 WebView2 下载操作保存工程，等待浏览器确认写完。另用包内 SprongMotion Worker 生成 BVH，记录浏览器版本和动作帧数。退出后逐项检查工程可读性与端口释放。检查结果保存在解压目录旁的 verify-profile/results.json。无界面自测跳过了用户实际选择保存路径的系统对话框。

## 服务和本机数据

- 桌面窗口仅连接自己的子进程，监听 127.0.0.1 的 48947 端口，冲突时依次尝试至 48967。窗口退出时标准输入管道关闭，Node 停服并清理模型子进程。不会复用开发工作台的服务。
- 用户数据保存在 %LOCALAPPDATA%/SkillStudio/WebProfile。不同端口对应不同的浏览器本地存储。重要作品要保存为 .skillproject 文件。
- 便携包不读取开发工程的 .local，不会打包用户密钥或私有模型。提供方可以事先通过 SKILL_AI_URL、SKILL_AI_MODEL、SKILL_AI_KEY 注入服务配置，也可以把本机模型配置放在解压目录内的 resources/.local/model.json。不要分发私人密钥。离线文字参数识别与本机动作模型独立运行。
- 程序为本地构建的未签名应用。正式对外发布前应另行进行发行签名、安装和目标设备兼容性验证。

## 组件和许可

[Microsoft WebView2 SDK](https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.3650.58) 按[微软分发文档](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/distribution)带上 Core、WinForms 和 x64 Loader，使用系统已安装的 Evergreen Runtime。打包时验证 NuGet 包 SHA-256，复制对应 LICENSE 和 NOTICE。Node.js 使用开发机安装的签名版本，并复制对应版本的[上游 LICENSE](https://github.com/nodejs/node/blob/main/LICENSE)。二者来源、版本和摘要写入 licenses/runtime.json。

应用依赖来自 package-lock.json，递归记录分发依赖及许可证。Mediabunny 的 npm 原始 src 和 LICENSE 单列压缩包。[SprongMotion-14M](https://huggingface.co/SegerEnd/SprongMotion-14M) 的权重及[运行库](https://github.com/SegerEnd/sprongmotion-runtime) 随 public/models 中的 Apache-2.0 许可、模型 NOTICE 和运行库 NOTICE 一并复制。人物来源见 public/actors/README.md。
