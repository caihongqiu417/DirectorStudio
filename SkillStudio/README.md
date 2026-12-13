# 星织 · 技能工坊

[拖动突进时间、借用其他作品、连续换步](FLOW.md) · [第 3 帧前冲](examples/27-before-strike.skillproject) · [命中后接入另一份作品的两段](examples/30-borrowed.skillproject)

[展开单招、改变步法与自由接招](STEPS.md) · [可改的落空分支](examples/23-miss-branch.skillproject) · [跨类型组合](examples/25-cross-graph.skillproject)

[动作、力度与墨色的实测和复现](IMPACT.md) · [从空白配招、换招与重开](LOADOUT.md) · [SDK 接口](sdk/README.md) · [独立宿主示例](examples/loadout.mjs)

从空工程创作角色动作和视觉技能。工程可重新打开，运行内核独立于引擎，不含伤害、联网或对局调度。角色、素材、试验场和创作界面位于内核之外。项目不依赖导演片场、地图或沙盒目录。

## 第一次试用

Windows x64 版完整解压后运行 SkillStudio.exe，需要 .NET Framework 4.8、Edge WebView2 Evergreen 和 WebGL 2。便携版附带本机动作模型，文字大模型与视觉模型由部署方选配。本地构建未经发行签名。

1. 在底部输入「先腾空放出三枚青色螺旋，九片花瓣，金色拖尾，追踪对手并定身两秒，命中后自动生成一圈紫色星环环绕自己并加速」。也可以点「两招联动」。
2. 点「对比原版」，回到预览，再点「采用」。左侧每一招可单独修改。「规则」中选择下一招、触发条件、等待和被动。没有生效、落空或目标免疫时，按实际事件决定是否连招。
3. 点选技能主体或拖尾，也可在右侧打开「动作」「造型」「路线」「反馈」「状态」「规则」「视听」。可锁定分组，也能勾选「只改」后再说一句。改动先预览，可放弃、采用、撤销、重做。
4. 「试验场」可换角色、阵营、站位、横移速度和环境。直接拖角色，点地面改落点。「路线」里的「在画面中调弧线」可拖动控制点。右键环绕，中键平移，滚轮缩放。右上设置可改变面板位置、技能列表和泛光。
5. 用「视听」编机位。暂停、定位到某一帧，调整全身、反面、近景或俯视视角，点「记录机位」。记录多个后切到「演出」看过渡。自定义机位优先，清空后恢复内置镜头。用眼睛按钮关特效审动作，左右方向键逐帧，空格播放，WASD 微调施法者站位。
6. 点击输入框旁的图片按钮可选图片或视频。通过「取色与定时」在原画面点选主色和边缘色、指定数量，在源视频前 0.25 到 2.5 秒间指定出手时刻。按当前工程帧率显示参考时间。视觉服务可用时采样一张图片或视频中五帧，模型对数量、时机和状态会猜错，手动指定的值优先。
7. 「保存」输出可编辑 .skillproject。「导出」生成带清单、工程、动作附件和 WASM 的 .skillpack，两者都可重开。「录像」按作品帧率逐帧编码视口和合成音效，优先 MP4，设备不支持时尝试 WebM。录像期间保持窗口尺寸。自动保存只在当前工作台本机用户目录中保留最近采用的工程，换设备或端口前请另存。

## 可编辑示例

| 工程 | 建议观察 |
|---|---|
| [01-flight](examples/01-flight.skillproject) | 人形多发挂点、追踪、两名目标冻结及解冻 |
| [02-linked](examples/02-linked.skillproject) | 本机生成的 BVH 动作，冻结触发自身环绕和加速 |
| [03-petals](examples/03-petals.skillproject) | 从宿主空会话创作，导入 GLB、九瓣自由造型、裁剪与变速 |
| [04-wing-spirit](examples/04-wing-spirit.skillproject) | 晨雾、非人形施法者、螺旋花瓣、定身和第二段被动 |
| [05-grove](examples/05-grove.skillproject) | 同组技能换林间场地和人形角色，演出镜头按第 0、38、87、145 帧记录 |
| [06-ripple](examples/06-ripple.skillproject) | 从手工新建开始，调整蓄力、拖尾、命中三种颜色与地面涟漪 |
| [07-resonance](examples/07-resonance.skillproject) | 自身螺旋环绕和加速，出手后被动触发六枚棱晶与地面碎晶 |

## 开发与接入

安装 Node.js 22.16 或更新版本，双击「启动星织.cmd」。也可在 SkillStudio 目录执行以下命令。

```powershell
npm ci
npm run build
npm run build:sdk
npm run check
npm test
npm start
```

打开 [本机工作台](http://127.0.0.1:48937/)。源码版使用 48937，可用 SKILL_PORT 修改。桌面版独立启动本地服务，从 48947 起选择可用端口。Windows 便携版制作及回归见 [delivery](delivery/README.md)。

- [纯 SDK](sdk/README.md) 通过 [sdk/index.ts](sdk/index.ts) 导出文档、候选、状态、联动、镜头插值、打包和内核。用 `npm pack ./dist/sdk-package` 生成独立包，用 `node dist/sdk-package/examples/sample.mjs` 在没有画面的进程播放。
- [C++ 与 WASM](native/README.md) 共享 C ABI 1。独立入口在 [sdk/runtime.ts](sdk/runtime.ts) 与 [public/runtime.wasm](public/runtime.wasm)。调用 `createRuntime(bytes)` 后用 `sample(skill,entities,time,origin,aim,origins?)`。实体首位为施法者，按稳定正整数 ID 标识。技能按字符串 ID 查找。右手系，Y 向上，米和秒。时间从起势计，位置取首发快照。动作占用用 `actionDuration(skill)`，预览边界用 `timeline(skill,entities,aim,origin?)`。接触以采样事件为准。
- [Unity](adapters/Unity/README.md) 和 [Unreal](adapters/Unreal/README.md) 的菜单打开本机工作台，创作完成后回传一份工程。接口和隔离项目复测见 [native/hosts.md](native/hosts.md)。实时逻辑可独立求值。固定演出的 [三维特效缓存](adapters/geometry/README.md) 只包含特效网格，换走位、换挂点后重新生成。宿主内的实时美术表现仍需适配。
- [动作与重定向](motion/README.md)、[离线动作模型](motion/service/README.md)、[造型与渲染](vfx/README.md)、[角色来源和许可](public/actors/README.md) 均可单独查看。翼兽是程序化角色，翼尖可作挂点，角色产生和存续交给宿主。
- [验证记录](tests/acceptance.md) 列出原速复拍、真实 UI 编辑、性能测量、三端对照和限制。

## 模型和素材

工作台先用明确的颜色、数量、动作、状态与联动词生成候选。造型优先检索结构库，缺失时按对称、分层、叶片与运动参数生成。每招支持内置动作、导入 BVH 或含人形动画的 GLB、以及「制作动作」先检索后交给本机 CPU 模型。声音用 Web Audio 合成，镜头由预设或可编辑的关键帧求值。没有通用网格生成或任意角色建模服务。

本机部署可在根目录 .local/model.json 或便携版 resources/.local/model.json 填入以下字段。相对路径以 .local 的父目录为准。模型文件和 llama.cpp 应来自受信任的本机安装。工作台使用独立回环端口，推理时才加载，闲置后退出。要为个人安装复制依赖，可参考 [本机安装工具](tools/local-models.mjs)，它只读取本机路径，目标目录需尚未存在。不要把个人配置、密钥或未获分发许可的文件放进便携包。

```json
{
  "server": "models/llama-server.exe",
  "weights": "models/text.gguf",
  "model": "Qwen2.5-Coder-7B-Instruct",
  "vision": {
    "weights": "models/vision.gguf",
    "projector": "models/projector.gguf",
    "model": "Qwen3-VL-2B-Instruct"
  }
}
```

替换模型时可设置 SKILL_AI_URL 为兼容 chat/completions 的完整地址，SKILL_AI_MODEL 为模型名称，SKILL_AI_KEY 仅由服务端读取。该选项优先于本机文件。需要支持结构化 JSON 输出，带图时还需多模态能力。启用后输入与参考帧会送到提供方，部署前应确认其数据处理条款。

## 研究和复用

参考 [Riot 特效教学](https://www.riotgames.com/en/artedu/visual-effects) 的动作可读性原则，把蓄力、飞行、命中和状态分开控制。参考 [three.quarks](https://github.com/Alchemist0823/three.quarks) 的批次组织，内核和特效实现保留在本项目。人形采用 KayKit 和 Quaternius 的 CC0 素材，模型和推理库实际使用 [SprongMotion-14M](https://huggingface.co/SegerEnd/SprongMotion-14M) 与 [官方运行库](https://github.com/SegerEnd/sprongmotion-runtime)。浏览器录像使用 [Mediabunny](https://mediabunny.dev/guide/writing-media-files)。随包保留许可和来源。示例均可继续修改。
