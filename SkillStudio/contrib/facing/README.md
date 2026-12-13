# 穿过后转身，接一段，再回位

[原速三联](C:/Users/26349/Documents/SkillStudioDev/loadout/facing/compare.mp4) 从左到右是直接切方向、位移进行到 54% 开始转、建议的提前转。各列使用同一份公共 SDK 轨迹和同一套局部姿势。只有转身时窗不同。其他录像有 [全身](C:/Users/26349/Documents/SkillStudioDev/loadout/facing/cross.mp4)、[演出机位与范围反馈](C:/Users/26349/Documents/SkillStudioDev/loadout/facing/film.mp4)、[反面](C:/Users/26349/Documents/SkillStudioDev/loadout/facing/reverse.mp4)、[左右换位](C:/Users/26349/Documents/SkillStudioDev/loadout/facing/mirror.mp4) 和 [换位缩短距离后落空](C:/Users/26349/Documents/SkillStudioDev/loadout/facing/miss.mp4)。

## 接口

只需 [index.ts](index.ts)。纯数学，不依赖宿主、引擎、演员、角色名、技能栏或题材。右手系，Y 向上，+Z 为零，朝向取 atan2(目标 x − 起点 x, 目标 z − 起点 z)。

- `facingYaw(from,to,elapsed,duration): number`。角度用弧度，时间用秒。先确定本段起终方向，再按所求作品时间单独采样。跨 ±π 仍返回连续角，如 179° 到 −179° 会停在 181°。把这个末值交给下一段可以保持角度数值连续。非正时长在零秒切换，窗前保持原朝向，非有限输入抛 RangeError。
- `facingDuration(from,to): number`。同向 0 秒，有转角时用 0.12 秒加上每 180° 的 0.24 秒。45°、90° 和 180° 分别为 0.18、0.24、0.36 秒。这是本样例建议值。手排时间优先。接线时窗代码见 [RESULT](RESULT.md)。
- 最短弧按带符号余数计算。恰好反向，保留原始差值的正负。反向向量分别用 atan2 后相减，在 π 处可能有一个浮点刻度误差。最初用严格大小判断，7,200 组方向中有 1,650 组因此翻转。现将该刻度内的差异按平局处理，π 两侧相差 10⁻⁸ 弧度仍分别选短弧。连续变化目标需要在转身起点锁定一对朝向，方向向量长度为零时保留上一朝向。函数没有逐帧历史。
- 将角速度前后各四分之一时窗的三次缓入缓出曲线解析积分，中段匀角速。起止角速、角加速度均为零。峰值为平均角速的 4/3。应将整圈特技的额外转角单独相加，最短弧对相差整圈的朝向返回原角。

## 复现

在 SkillStudio 目录依次运行。使用工程已有依赖和本机 Chrome、FFmpeg、ffprobe。仅审片夹具用 Three、esbuild、Playwright 与工程 SDK。浏览器走 SwiftShader 软件绘制，页面脚本在内存里打包，自用回环随机端口用完关闭。主入口无需构建。

```powershell
$out = Join-Path $HOME 'Documents/SkillStudioDev/loadout/facing'
New-Item -ItemType Directory -Force -Path $out | Out-Null
$env:TEMP = $out
$env:TMP = $out
node node_modules/typescript/bin/tsc --noEmit --strict --skipLibCheck --target ES2022 --module ESNext --moduleResolution Bundler contrib/facing/index.ts contrib/facing/facing.test.ts
node --import tsx --test contrib/facing/facing.test.ts
node --import tsx contrib/facing/edit.mjs
node --import tsx contrib/facing/stress.mjs
node contrib/facing/capture.mjs
node contrib/facing/audit.mjs
node contrib/facing/play.mjs
```

- facing.test.ts 查最短角、镜像、半圈、零时长、时间边界、导数、乱序重采和帧率。stress.mjs 取 24 个方向、3 个世界位置和 3 个帧率，实际运行 216 组组合。记录在 [stress.json](C:/Users/26349/Documents/SkillStudioDev/loadout/facing/stress.json)。
- edit.mjs 从空工程通过 fighterEdit 逐句添加“穿过对手”“普攻”“回到原地”。将三段分别绑定到可替换入口，试换绑并取消，按第一、二、三、二的顺序组合。经 Session.propose、采用、撤销、重做、导出、重新解析。原技能保留，副本从 skills[3] 起。工程、[候选](C:/Users/26349/Documents/SkillStudioDev/loadout/facing/edits.json)、[公共序列](C:/Users/26349/Documents/SkillStudioDev/loadout/facing/host.json) 和 [逐帧轨迹](C:/Users/26349/Documents/SkillStudioDev/loadout/facing/tracks.json) 可复查。工程节点 ID 每次新建，单次保存重开稳定。
- capture.mjs 与 stage.mjs 在独立场地加载现有两位演员、挂点及局部姿势混合。移动前 0.13 秒混上段终姿，最后 0.14 秒混入下一段起势。出手挂点在 SDK 判定试验中用施法者位置，审片时另量实际掌心和装饰末端。范围反馈只显示提示环与主拍反馈。用 `--metrics` 跳过编码，`--contact` 只量主拍和相邻帧。audit.mjs 核验 [关节和支撑](C:/Users/26349/Documents/SkillStudioDev/loadout/facing/audit.json)。play.mjs 复播并生成 [回放记录](C:/Users/26349/Documents/SkillStudioDev/loadout/facing/play.json)。
- 录像缓存 F0–80 共 81 帧，30 fps，640 × 360，三联合屏 1920 × 360。八条 1 倍速和合屏 0.5 倍速完整回放均为零丢帧。未测实时帧率。

## 关注帧和边界

- F11 与 F44 直接切换时腕部世界转角为 178.27°、178.16°。提前转后为 9.75°、13.16°。髋部单帧位移由 180、180 mm 降到 28、24 mm。F37 是提前转时全段最大腕转，45.86°，此时仍在回位，步态和转向叠加。角度求值不能单独消除快速位移期间的脚步滑动。
- F11–19、F44–52 以靠地的左脚趾骨为水平参考，分别量相对首帧的最大距离。建议时窗下为 8.0、12.6 mm，左脚鞋底最高离地 5.0 mm，另一脚在迈步。整段逐帧最低鞋底到平地绝对误差低于 10⁻⁶ m。最终鞋底用 _Feet 蒙皮顶点求值，趾骨漂移不等价于鞋底每个点的移动量。
- F21、F54 均为实体 2 的范围事件。此时掌心到对方最终蒙皮三角面的最小距离为 169、901 mm，装饰末端分别为 443、3 mm。相邻帧和落空数据见 [surface.json](C:/Users/26349/Documents/SkillStudioDev/loadout/facing/surface.json)。这些是点到表面的距离，不能证明整个持物或两人网格没有相交。穿越路径本身使两人短暂重叠。落空场景目标移至 (0,0,3) m，穿越上限改成 0.45 m，未产生穿越，两个事件皆为 −1。
- 本轮只验证公共 SDK 和独立审片页。公共 app/view.ts 已引入两个函数，读取时仍以 54% 为转身起点。主会话负责选择时窗与最终接线。未改演员、公共文件或发布包。未测任意骨架、任意图结构的全程姿势过渡，也未验证完整工作台和导出宿主的交互。

## 参考与来源

核对了 [ROS angles 的公开实现](https://github.com/ros/angles/blob/ros2/angles/include/angles/angles.h) 对角差归一化的处理，本实现为镜像保留半圈符号。参考 [Epic Motion Warping](https://dev.epicgames.com/documentation/en-us/unreal-engine/motion-warping-in-unreal-engine) 对旋转时间窗的安排、[Riot 动画师](https://www.riotgames.com/en/artedu/character-animation) 对姿势与间距的检查和 [Maya Playblast](https://help.autodesk.com/cloudhelp/2024/ENU/Maya-Animation/files/GUID-1C6EDC8D-DA67-490E-81F1-1205336DEBD9.htm) 缓存作品帧的做法。没有复制外部代码或素材。使用本工程 [已有 CC0 角色](../../public/actors/README.md)、原装饰和动作，未改原件。试验地面、标记和录像由脚本生成。
