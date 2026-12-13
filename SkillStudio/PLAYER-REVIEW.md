# 星织 · 从一句话到一张能试放的蓝图

直接打开「技能蓝图」。试放后有两种改法。可以说想改哪里，也可以暂停在这一帧，选中节点，点「画一画」，在画面上画出想要的变化。预览满意后点「采用」，再点「保存」。

## 第一次用，跟着做一招

[74 秒实操录像](C:/Users/26349/Documents/SkillStudioDev/blocks/guide-1797094269921/guide.mp4)从空工程开始，带操作字幕，录制时关闭了远端生成。想直接接着改，打开 [08-blueprint](examples/08-blueprint.skillproject)。

1. 点「加节点」选「突进」。写“手持月杖横扫，挥出一道金色近身光弧”，点「新建一段」。也可以直接在空工程输入“先突进三米，挥出金色光弧，命中后击飞”，点「生成蓝图」。
2. 从突进右侧的「结束」拖到横扫左侧白点。拖动标题可以排版。接线也可以依次点两端。
3. 加一个「击飞」，从横扫的「命中」接过去。再加一个「护盾」，把横扫的「出手」连到它。点线可以改触发时机。现在有两个可以独立调整的结果。
4. 点「试放整图」，在「试验场」移开对方，再播放一次。观察护盾和击飞分别有没有发生。选中横扫单独改色，确认其他段没变。
5. 点「声音」，写“出手像丝绸划过，命中时像冰裂”“用笛子和弦乐，留点空”“命中时音乐让开一点”。「试听整段」后可取消或采用。[11-score](examples/11-score.skillproject) 带可修改的声音描述，[全身录像](C:/Users/26349/Documents/SkillStudioDev/blocks/mix-one/全身.mp4) 带立体声音轨。
6. 「保存」得到可继续编辑的工程。「导出」得到交接包。两种都可以在「打开工程」里重开。录像单独导出，不能用成片恢复节点。

## 两个连续修改的例子

[三招原速实录](C:/Users/26349/Documents/SkillStudioDev/blocks/三招实录.mp4)依次展示突进接横扫、蓄力范围、持剑旋转。最后一段选用「演出」自动取景，[查看大圈边缘](C:/Users/26349/Documents/SkillStudioDev/blocks/turn-stage/演出.mp4)。

- 打开 [09-range](examples/09-range.skillproject)，切到「俯视」画一个圈，说“蓄力的时候就亮这块，蓄完让里面的人飞一点”。看到结果后，只画小一点的圈。再说“蓄力太久了”。[录像](C:/Users/26349/Documents/SkillStudioDev/blocks/range/全身.mp4)展示蓄力与范围反馈。[独立交叉记录](contrib/scenarios/DRAWING.md)中第 32 帧，两个人变成一个人，最后一句把蓄力从 0.78 秒缩到 0.55 秒。
- 打开 [10-turn](examples/10-turn.skillproject)，输入“想要速度更快”。再暂停，圈中角色手上正在转的剑，画长一点，补一句“这把再大点”。对照转速、剑的可见长度和地面有效范围。三项分开保留。取消时回到上一版。[原速全身](C:/Users/26349/Documents/SkillStudioDev/blocks/turn-v2/全身.mp4)与[背面](C:/Users/26349/Documents/SkillStudioDev/blocks/turn-v2/反面.mp4)使用同一份工程。

## 哪些已在工作台实测

- 工作台用 React Flow 显示和编辑节点。支持拖线、改等待、并行播放、断开、撤销重做、拒绝循环以及保存重开。动作与特效能独立微调。开放式对话和参考素材分析取决于模型服务，便携包内有本机规则和动作模型。配乐和音效由文字驱动的编曲、合成及混音模块生成。
- [三条线的原件](contrib/scenarios/three-lines.gesture.json) 和 [第 12 帧原件](contrib/gesture/frame12.ink.json) 可以直接在「打开工程」中载入。保存后，旧文件内容留在工程中，点「取回原稿」下载。两份原件导入、重开以及再编辑后重开，共六次取回文件，字节一致。[迁移复测](C:/Users/26349/Documents/SkillStudioDev/sketch/run-1797105930400/report.json)
- 旧多边形范围按圆形近似，可能改变边缘判定。旧道具沿用现有模型，圈选和重画保留，不会切回旧镜头。缺帧号和镜头的轮廓用第零帧俯视笔迹示意。自由线仍保留为笔迹。转换时有提示。单独的笔刷实验页有更多轮廓功能。
- [双接触复测](C:/Users/26349/Documents/SkillStudioDev/blocks/audio-cross/README.md) 对两次主接触的预览和录像音频调用单独渲染，48 kHz 下两声相隔 1152 个样本。受控音频测试没有测物理扬声器延迟。带配乐的真实工程另有 [四机位原速回放记录](C:/Users/26349/Documents/SkillStudioDev/blocks/mix-one/playback.json)。
- [职业与技能机制核对表](contrib/coverage/coverage.html) 是开发过程中的检查清单。按官网目录取到 131 项匹配页面的 532 个技能栏，同一技能可能有多个标签。分类、匹配到字段、独立运行、可以在工作台从空白做出来是四种不同结果。未完成逐英雄验证。

## 接入与复现

本轮 `npm test` 通过 137 项，单独安装 SDK 的两个测试均通过。Windows 便携版解压后读取 11 个示例，独立窗口成功创建工程、生成动作并保存。[最终版工作台笔迹测试](C:/Users/26349/Documents/SkillStudioDev/blocks/turn-stage/report.json)覆盖两份旧稿、从头画转圈、画范围和接续追改。[最终成片回放](C:/Users/26349/Documents/SkillStudioDev/blocks/review-final/playback.json)记录三招共 327 帧，浏览器原速解码未丢帧。之前在并行构建中观测过回放超时，这些数据不能等同于所有设备的实时编辑帧率。

旋转的改动可用[修改前](C:/Users/26349/Documents/SkillStudioDev/blocks/turn/全身.mp4)和[修改后](C:/Users/26349/Documents/SkillStudioDev/blocks/turn-stage/全身.mp4)对照。旧版在第 39 帧已经回到待机，转身还在继续。现在第 12 至 72 帧持续转三圈，再完整收势。Ranger 骨架的支撑脚踝在旋转主体段最多漂移约 3.6 厘米。护盾的[独立渲染复测](C:/Users/26349/Documents/SkillStudioDev/vfx/aura8/review.json)在浏览器直出时出现过少量颜色通道相差 1/255 的情况，静止重绘也能观测到。RenderDoc 只抓到浏览器启动帧，未核实护盾的逐像素历史。

声音调研和实验资料见[玩家描述与听感](contrib/listen/EVIDENCE.md)、[音效](contrib/soundfx/RESULT.md)、[音乐](contrib/music/RESULT.md)、[独立特效](contrib/effectkit/RESULT.md)及[口语和盲听实测](contrib/avcheck/QUALITY.md)。波形圈选和盲听属于独立实验页，真人风格识别率仍待验证。

[独立 SDK](sdk/README.md) 以 `createRuntime(bytes)` 创建实例。`sample` 从起势零秒采样。右手系，Y 向上，距离用米。首个实体是施法者，实体用稳定正整数 ID，技能用稳定字符串 ID。动作占用读 `actionDuration`，组合演出读 `buildSequence`。传入真实挂点 `timeline(skill,entities,aim,origin)` 取得预览长度。接触事件读实际采样。内置持续旋转可用 `sampleTurn` 取得弧度与姿态时间。

编排、音效、音乐、混音和特效按需从 `@skillstudio/sdk/score`、`/soundfx`、`/music`、`/mixlab`、`/effectkit` 导入。特效 SDK 返回绘制数据。[编排协议](contrib/score/TYPES.md) 中的高级交互和各视听实验页仍有独立功能，主工作台只接入了其中一部分。

在 SkillStudio 目录运行。浏览器测试使用本机工作台 48937 端口。可通过 SKILL_PORT 指向单独启动的服务。导出录像的校验用到 ffprobe。

```powershell
npm run check
npm test
npm run build:sdk
node --test tests/sdk-score.mjs tests/sdk-extensions.mjs
node tests/graph-ui.mjs
node tests/sketch-ui.mjs cross spin field
node tests/audio-window.mjs
node tests/blueprint-guide.mjs
node tests/av-workbench.mjs
```

## 为什么让玩家先说，再动手连

[Riot 的设计工具复盘](https://www.riotgames.com/en/work-with-us/disciplines/engineering/engineering-tools-designers-legends-runeterra)记录了团队曾用《英雄联盟》的 BlockBuilder 做早期实验。星织采用可重组节点，把关系画出来，常用动作只需一句话。需要变换时机、替换一段或同时触发时，再让玩家看见连线。[ComfyUI 的子图](https://docs.comfy.org/zh/interface/features/subgraph)给复杂图的分层提供了参考。

[Riot 的清晰度原则](https://www.leagueoflegends.com/en-us/news/dev/clarity-in-league/)强调视觉与声音帮助玩家辨认和响应技能。[角色设计实例](https://www.leagueoflegends.com/en-us/news/dev/champion-insights-lillia/)和[《王者荣耀》美术团队访谈](https://www.uisdc.com/king-glory-art-interview)说明角色动作与视觉设计如何相互配合。这里的验收先看固定全身表演，再开特效、听接触声，最后换机位复看。参考的是制作方法，样例角色与效果没有取用这些游戏里的资产。
