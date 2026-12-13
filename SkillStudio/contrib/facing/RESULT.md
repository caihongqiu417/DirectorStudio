# 转身与回位复核

[核心](index.ts) 导出 facingYaw(from,to,elapsed,duration) 与 facingDuration(from,to)，单位为弧度和秒。无依赖，不读技能、入口或演员。保持上段末角作为下段起点，转身不写位置和事件。90° 建议 0.24 秒，180° 建议 0.36 秒。

**建议主会话调整 app/view.ts 的转身起点。** 若穿过目标后立刻反向接招，等位移过半才转，会把大部分转角留到脚已着地时。建议将下列时窗用于相邻的运动和动作。实测样例中位移 0.35 秒，在第 0.035 秒开始转，到 0.395 秒结束，主拍仍在 0.70 秒。

```ts
const span = facingDuration(yaw,endYaw)
const lead = Math.min(.9 * traverse.behavior.duration, .875 * span)
const begin = traverse.start + traverse.behavior.duration - lead
const duration = Math.min(span, Math.max(0, next.start + next.skill.release * .7 - begin))
actor.root.rotation.y = facingYaw(yaw,endYaw,t-begin,duration)
```

[编辑工程](C:/Users/26349/Documents/SkillStudioDev/loadout/facing/cross.skillproject) 中第四个节点是组合入口。另有 [镜像](C:/Users/26349/Documents/SkillStudioDev/loadout/facing/mirror.skillproject) 和 [换位落空](C:/Users/26349/Documents/SkillStudioDev/loadout/facing/miss.skillproject)。入口类别只存在于编辑夹具，试验使用公共 bindSlot、composeSlots、Session 和 buildSequence。

[原速三联](C:/Users/26349/Documents/SkillStudioDev/loadout/facing/compare.mp4) 左为直接换向，中为 54% 时开始转，右为提前转。F11–19、F44–52 左脚趾漂移由中列 459、464 mm 降到右列 8、13 mm。F11、F44 右腕相邻帧转角由左列 178°、178° 降到右列 9.75°、13.16°。F21、F54 事件与原位移相同，样例回位误差 0 m。

独立类型检查和 7 组测试通过。216 组公共 SDK 组合共 432 次反向，24 / 30 / 60 fps 单帧最大转角 27.78° / 22.22° / 11.11°，回位误差小于 10⁻⁶ m。八条原速片各 81 帧，复播无丢帧。

剩余限制包括穿越时两人短暂重叠、F37 快速回位时腕转 45.86°。独立复拍使用宿主演员和单独的姿势混合、机位与提示环，未验证主工作台或导出宿主。未修改公共接线。详见 [复现、数据与来源](README.md)。
