# 让人物和技能响应当前地图

## 从地图开始

打开 Start.cmd。在空地图绘制道路、地面或植被，检查预览，点「采用」。按 F5，工作台会找能容纳两名角色的站位，未准备的演出或技能会临时借用示例。要换人物，在 NPC 或技能页选择角色并采用，重新试玩。按 Tab 切换操控对象。要改变初始站位，走到目标位置，朝向想看的方向，按 G → 使用当前位置 → 预览试走 → R。若地图编号改变、站位被挡或没有足够空间，系统重新寻找可用位置。

按住 Shift 奔跑，F 起跳。草地、树木、铺路和水面来自场景数据。G 面板可改变天气、风速、方向、音量，或临时覆盖地表以比较脚感。「人物姿态响应」控制骨架附加动作。按 G 关掉面板保留当前试玩状态。「预览试走」只更改本次体验，点击「采用」后按 Esc 回编辑器，Ctrl+S 保存。若仍在预览，先按 Esc 放弃预览，再按 Esc 返回。打开其他工程时要确认替换。

| 体验 | 怎么复现 | 观察点 |
| --- | --- | --- |
| [山路来信](showcase/Mountain.directorproject) | 从石路向右跑入草地，起跳落地，再调风雪 | 脚步音、植被退让、落地缓冲、压痕与回弹 |
| [积冰](showcase/Environment.directorproject) | 按 1，走过局部冰面，松开方向键，等待 8 秒 | 低摩擦滑行，随后恢复原地表 |
| [听潮湾](showcase/Shore.directorproject) | 按 Q，W 向前约 6.7 米入水，按 1，退回岸上 | 沙地、涉水与出水，技能即使没打中人也会激起水波 |

可以把任一工程拖到 Play.cmd 上。要自定义，按 G → 条件规则 → 添加规则。选「施放技能」「任意地表」和第一招，响应选「结冰」，半径 3.6 米，持续 8 秒，强度 1。使用「技能命中」时只接收实际命中事件。移除旧技能后需改选新技能。没有符合条件的自定义规则时，施法、落地与命中仍有默认响应。

## 接入与数据

[安装与最小运行示例](sdk/README.md)包含无渲染版和 Three.js 版。[Unity 规则桥](UnityProject/ENVIRONMENT.md)可单独复制。统一工程保留原生地图、演出、技能和物理文件。可选的 environment 为 UTF-8 JSON，最长 65536 字节，有独立 CRC32。只保存已采用的设置、规则和站位。已经产生的脚印、局部效果计时和速度属于一次试玩的临时状态。新版能读旧工程，带环境段的文件请使用 0.2.0 或以上版本。

- 地图地面查询需要提供高度、可选法线、表面材质、水位和遮挡高度。水位是世界 Y 坐标。长度用米，时间用秒，速度用米每秒。角色 yaw 用弧度，风向 angle 用度，0 指向 +Z，90 指向 +X。场景采用右手系，Unity 在导入边界转换 X。
- 每个角色单独持有运动状态。先清理上一帧姿态，求位移，采样原动画，再传入每个角色的 root、编号、位置和动作。人物姿态求解坡面双脚、躯干惯性与落地，之后叠加低枝接触。支持示例骨架和常用 Mixamo 命名。自定义骨架需对照 [stance-view.js](stance-view.js) 绑定。找不到所需骨骼时保留原动作。
- 树木采用 InstancedMesh.userData.ids 与 stage.treeIds 关联，灌木可用 stage.vegetationIds。树冠基于静止网格采样近似接触，枝叶弯曲由渲染器表现。地形的局部细分要求可识别的规则索引网格。道路的雪印用材质压痕，基础路线和碰撞保持不变。自有渲染器可以直接消费物理模块输出。
- 每份工程最多 12 条规则。触发事件包括 step、sprint、land、enter、cast、hit。技能过滤使用稳定的技能 ID。响应可选 gust、wet、dry、snow、ice、melt、leaves、dust、wave。半径为 0.3 到 12 米，时长为 0.25 到 30 秒，强度为 0.1 到 3。宿主每个固定步传入一次新事件。物理最多保留 64 个作用区，材质着色器同时采样附近最多 8 个区域。
- 地面 override 用于比较脚感，不改原地图几何。工作台对主控角色计算摩擦、踏步和游泳，NPC 采用跟随和受力位移。水面是高度采样和局部响应。没有全场流体求解，也没有给任意外部资产自动制作骨架或替换材质。Unity 示例提供 C# 规则和站台回放，游戏宿主负责输入、呈现和音频。

## 复验

从源码安装和编译后，从仓库根目录执行。浏览器脚本使用真实页面控件和键盘输入，默认寻找 Chrome，路径可用 ZAOJING_BROWSER 指定。RECORD=1 需要 ffmpeg。输出目录请放在检出目录外。

```sh
node --test StudioKit/sdk/project.test.mjs MapStudio/physics/actors/locomotion/test.mjs MapStudio/physics/actors/stance/test.mjs MapStudio/physics/environment/response/index.test.mjs
node StudioKit/sdk/verify.mjs --browser
node StudioKit/environment.test.mjs ../env-run
node StudioKit/shore.test.mjs ../shore-run
node StudioKit/stance.test.mjs --video
```

姿态对照使用同机位原动作和开启响应的两名演员。30 fps，从第 0 帧计数。在 16.2° 测试横坡的第 22、36、45 帧，采样鞋底的最大垂直误差从 76.42 毫米降至 1.82 毫米。第 22 到 45 帧最大支撑漂移 2.44 毫米。第 77 帧松开方向，95 帧起跳，114 帧落地。数值只适用于该固定测试条件。足迹单项片使用轨迹输入和测试材质，完整人物联动见环境和海岸实录。
