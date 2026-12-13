# 树冠、枝条和人物避让

`index.mjs` 导出零依赖的 `createCanopy`。长度以米计，时间以秒计，世界 Y 轴朝上。人物 yaw 单位为弧度，0 朝 +Z。配套的 Three.js 视图位于 `StudioKit/canopy-view.js`。

```js
stage.begin()
const view = createCanopyView(stage, {
  createCanopy, surface: stage.surface, windAt: wind.sample,
  rules: { actorResponse: 1, shedding: 1 },
  onContact(event) { friction.set(event.actorId, event.drag) }
})

// 每个模拟步先撤掉上一帧的姿态，再采样基础表演和环境。
view.beforePose()
actor.update(dt, action)
const contacts = view.step(dt, { actors, hits, weather, config })
// 先应用地面站姿。树冠在最后对上身做增量旋转。
view.draw()
stage.render()

// 重播前执行 view.reset()。退出时按相反顺序销毁各层。
view.dispose()
stage.end()
```

`stage.treeIds` 是地图编译后树木实例的 ID 集合。视图按 `InstancedMesh.userData.ids` 连接树皮与树叶，保留原网格、实例矩阵、着色和纹理，主渲染、方向光深度和点光距离使用同一弯曲函数。没有 ID 集合时只识别地图生成器标注了 LEAF_PIGMENT 的批次和对应树皮。地图换场或重新编辑树木后重新创建视图。

## 输入、响应和规则

- 角色为 `{id, x, y, z, yaw, vx, vy, vz, root, action?}`。脚底为坐标原点。可明确指定 `height`、胶囊半径 `radius` 和 `canopyWeight`。视图会从头骨估算缺省身高。常见的脊柱、头、上臂、前臂和腕部命名可自动识别，缺失骨段会跳过。角色的根、髋、腿和腕部局部旋转由原表演保持。
- 攻击者和受击者可传 `action` 为 `cast`、`sweep` 或 `hit`，已有上身反应逐渐释放。传 `config.procedural=false` 立即关闭姿态响应，树枝和掉叶仍继续。
- 命中为 `{id, x, y, z, radius, strength}`，在球形范围内施加一次冲量。连续多个更新带同一 ID 时去重，消失后可再次使用。`weather.rain` 和 `weather.snow` 为 0 到 1，改变摆动阻尼和下落速度。风速为世界向量，单位 m/s。水面是绝对高度，可传数字或含 `y` 或 `height` 的对象。
- `step` 返回本步的接触数组，含 `actorId, treeId, part, x, y, z, speed, drag`。位置是弯曲后采样点的世界坐标。宿主可读取摩擦系数 `drag` 调整运动或声音，模块不直接写角色速度。需要留存时复制数组。姿态响应可从 `view.engine.reactions.get(actorId)` 读取。`lean, turn, duck` 为弧度，`guard` 为护脸权重，`side` 是角色局部 X 轴的正负方向。
- `view.configure({...})` 可热调 `wind, brush, impact, shedding, actorResponse` 倍率，缺省 1，范围 0 到 4。`stiffness` 为刚度倍率，范围 0.25 到 4。`friction` 为摩擦系数上限，缺省 0.24，范围 0 到 1。`maxLeaves` 在创建时设置，缺省 256，最大 4096。`reset()` 保留规则并重置种子和运动。
- 直接使用 SDK 时传 `createCanopy({trees, surface, windAt, rules, seed, maxLeaves})`。每棵树提供 `{id, x, y, z, height, radius, evergreen?, probes}`，位置是根的世界坐标，半径包围树冠。探针数组也可由无参函数延迟提供。每个探针含 `{x,y,z,h,radius,leaf}`，坐标为以根为原点的世界轴向偏移，`h` 为模型局部高度比例，`leaf` 区分枝叶和木质结构。`engine.sample(tree, probe)` 返回当前相对根的偏移，`tree` 取自 `engine.trees`。树冠与枝条分别使用阻尼振子，探针来自树皮顶点和边以及叶片中心。空间占用为近似采样，无法保证每一片叶和角色蒙皮完全分离。落叶为带原树色调的独立实例，不会永久剪除源网格。编辑器拾取仍使用静态原型。

## 技术参考

分层风响应参考 [Guerrilla 植被分享](https://media.gdcvault.com/gdc2018/presentations/gilbert_sanders_between_tech_and.pdf#page=20) 和 [Santa Monica 动态风场](https://www.gdcvault.com/play/1026036)。上身叠加、手臂目标和肘弯方向参考 [Epic 分层动作与双骨 IK](https://dev.epicgames.com/documentation/en-us/unreal-engine/virtual-bones-in-unreal-engine)。复核方法参照 [Maya Playblast](https://help.autodesk.com/cloudhelp/2024/ENU/Maya-Animation/files/GUID-1C6EDC8D-DA67-490E-81F1-1205336DEBD9.htm) 和 [动画回放调试](https://dev.epicgames.com/documentation/en-us/unreal-engine/animation-rewind-debugger-in-unreal-engine)。
