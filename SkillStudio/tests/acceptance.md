# 2026-12-12 工作台验收

本次使用 Windows x64、RTX 5070 Ti Laptop GPU 12 GB、Chrome 158.0.8127.37、WebGL 2 / ANGLE D3D11。素材与角色均来自独立工作台。从新浏览器配置开始操作，正式录制按帧号取样。用 [Maya Playblast](https://help.autodesk.com/cloudhelp/2024/ENU/Maya-Animation/files/GUID-1C6EDC8D-DA67-490E-81F1-1205336DEBD9.htm) 和 [Epic 回放调试](https://dev.epicgames.com/documentation/en-us/unreal-engine/animation-rewind-debugger-in-unreal-engine) 的思路，把实时预览、逐帧生成和整片回放分开核对。视频、测量和工程保存在此电脑的「文档 / SkillStudioDev」。下文中的子目录均相对于它。

## 玩家路径

- `final-reopen` 从空工程生成、对比、采用，只改拖尾到 0.85 秒，撤销和重做，换角、拖动目标。保存工程和技能包，分别清空重开，核对工程完整相等和内核有效性。
- `host-ui2` 从空宿主会话生成，导入 GLB，切换到 Spellcast_Raise，裁入 0.1 秒并调整到 1.2 倍。回传后再次打开检查，原有工作台工程独立。
- `kit-ui2` 从空工程生成冰蝶，使用本机 CPU 动作模型生成右手挥手，追加环身灵珠并选中接触后被动释放。第 97 帧冻结和加速同时生效，重开后该帧状态一致。
- `player1/edit.mp4` 实际工作台操作录屏，按浏览器画面时间戳编码，静止或丢帧处会重复上一画面。手工改为旋涡，换翼兽和晨雾，保存后重新加载。再从空工程用视频设出手帧 24、点取颜色、指定三枚，检查数量覆盖描述中的两枚。流程测试关闭了外部大模型建议。实际模型另见 [视觉复测](vision.md)。
- `vision-local` 使用工作台独立本机模型目录再次验证。截图和视频的接口时间分别为 26.112 秒和 14.514 秒。两次都生成、采用、保存并重开。模型仍会误判数量和离手时间。参考面板可逐帧核对、明确指定细节。耗时随缓存和硬件负载改变。
- 文字端检查发现“起一个四字的名字，飞出五枚棱晶”曾把名字的量词当成技能数量。回归检查排除目标、命名和结构计数，显式保护画面可见性与跨招印记。用 `node tests/local-release.mjs` 对个人安装中的服务运行完整验证，不对外发送参考。该测试需要本机文字与视觉模型，读取使用者指定的安装目录。修正后本机 Qwen2.5-Coder-7B-Instruct 与参数规则合成「星落棱晶」，5 枚、深蓝、金色拖尾、主体和绽放可见，未附加状态。该次接口用时 85.374 秒。快速预览不必等待模型。
- 最终工作台还用林间场景重跑了整套分句生成、采用、换角、保存、重开、参考视频指定参数的测试。对应 `final-author/edit.mp4` 与 `final-author/chain.skillproject`。46 项单元和集成测试均通过，详见 `tests-final.txt`。

## 作品与复拍

视频可在工作台直接用「录像」导出。作品时间轴从第 0 帧开始。接触帧向上取整，记录技能范围进入时刻。晶蝶、花瓣和角色模型表面的精确相交不参与判定。三个目录都有 .skillproject、.skillpack、review.json、播放记录 playback.json 和各机位原片。

| 目录 | 30 fps 帧段 | 观察点 |
|---|---|---|
| final-ice | 0–135 | 法师三发追踪，24 帧出手，48 帧首次冻结。全身和反面 |
| final-grove | 0–180 | 同一套定身联动从翼兽换到林间人形。48 帧首次接触，72 帧自身加速。素排、全身、演出、反面，演出走四个指定机位 |
| resonance2 | 0–144 | 翼兽双翼聚气，24 帧自身环绕，84 帧首次地面接触。素排、全身、反面、演出 |

`技能实测合集.mp4` 依次采用以上三个目录的全身、演出和全身，保持原速和完整帧段，共 462 帧、15.4 秒、1440 × 810、H.264/AAC。10 个原片预加载后在 Chrome 以 1 倍速从头播放至结束，核对总帧数和浏览器报告的解码丢帧。音轨存在与时长另用 ffprobe 检查，播放自动化静音运行。

## 改进记录

1. 多发时末发挂点曾沿用首发位置。抬手和聚气加入连续保持，逐次采样真实掌心。外部动作仍尊重原片，过短会提示检查。平地支撑、步幅、腾空测试见 [动作测试](motion.test.ts)，翼兽另测翼尖高度和八种动作。
2. 初次晨雾复拍第 42 帧中人物和花瓣发灰。调整雾的起始距离与地面明度，回到原机位看角色、花瓣与命中圈。灯光只保留三盏共享点光，避免按弹数增加灯具。
3. 地面涟漪在 1.62 秒附近少了下半圈。RenderDoc 回放 D3D11 事件 38，像素 (377,113) 上的两个三角形原先深度失败，调整贴地精灵朝向后通过。证据在 `vfx/floor-review.json`。原速全身、演出和俯视各 139 帧。
4. UE 首次颜色读回全黑。第 42 帧捕获指向默认材质与背面剔除。等待逐材质缓存完成后复核同一像素，随后重放两组完整 178 帧。详见 [三端渲染](../adapters/geometry/README.md)。WebGL 相对 Unity 和 UE 的可见掩模重合率为 91.7% 到 93.1%，颜色仍有差异。缓存包含三维特效，不包含相同场景、角色或任意动态遮挡。另在 91 帧上对比三端即时逻辑，详见 [原生宿主](../native/hosts.md)。
5. 联动曾在第二招开始时重新按初始速度外推，造成已定身目标瞬移。按状态边界累计全局位移和路程，并据此取下一次释放快照。实时世界在释放后改变方向、叠加另一技能的即时控制等情况仍需宿主重新求值。

## 性能

`final-perf/report.json` 记录了高品质泛光、1440 × 810 视口、每组约 3 秒、预热后的三个短样本。用 requestAnimationFrame 观察不同作品时间，不能代表显示器的实际呈现帧数，也不能据此推出 60 fps 或低端设备表现。单次内核采样在 Node 中另测。

| 角色 / 飞行物 | 作品帧更新率 | 相邻作品帧间隔 P95 | WASM 采样 P95 |
|---|---:|---:|---:|
| 3 / 3 | 30.00 fps | 33.5 ms | 0.044 ms |
| 10 / 9 | 30.00 fps | 37.6 ms | 0.151 ms |
| 18 / 17 | 30.04 fps | 37.6 ms | 0.359 ms |

## 复现

先运行工作台，安装本机 Chrome、ffmpeg 与 ffprobe。以下命令在 SkillStudio 目录运行，默认产生新的测试文件夹。需要复现视频参考时，将全身原片路径传给 REFERENCE。

```powershell
npm run build:sdk
npm run check
npm test
node tests/workbench.mjs
node tests/host-edit.mjs
node tests/kit-editor.mjs
node tests/performance.mjs
$env:REFERENCE = "$HOME/Documents/SkillStudioDev/film1/全身.mp4"
node tests/player.mjs
$env:STUDY = "$HOME/Documents/SkillStudioDev/retake-$([guid]::NewGuid().ToString('N'))"
$env:INPUT = 'examples/05-grove.skillproject'
$env:RIG = 'ranger'
$env:CAMERAS = '素排,全身,演出,反面'
node tests/movie.mjs
node tests/vfx-playback.mjs $env:STUDY
```

## 已知范围

自由造型建立在可编辑的片形、排列、层数和曲面参数上。拖绘支持一条带横向偏移和高度的弧线。技能组按每招一条后继关系预览，循环走一轮。状态和速度有实际数据，试放会开始新的一次演出。宿主负责常驻角色、召唤物生成、持续对局和跨实例调度。没有对任意外部模型、任意长动作、复杂服装碰撞和所有设备做验收。
