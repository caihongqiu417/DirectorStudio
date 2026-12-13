# 定向位移子目标已完成

[index.ts](index.ts) 导出纯函数 `planTraversal(actors: Entity[], aim: Point, mode: "through" | "return", distance: number, anchor?: Point): Point`。只引入 SDK 类型，运行时零依赖。主入口可在穿身节点起动时保存起点，在返回节点起动时传入当前演员快照与该起点。任意槽位均可调用。[接线示例及复现命令](README.md)

[独立回归](traverse.test.ts) 共 9 组，全部通过，严格 TypeScript 检查通过。2048 组有高差、平移及斜向输入逐项核对两种模式，实测三维位移均不超过额度，左右镜像误差为 0。移动对手走出走廊后施法者停在原位；两人水平重叠时沿所选方向分开；打乱数组后同距仍取较小 ID。实测先向前穿 3 米、保存的起点保持不变，换位后回程额度 2 米时停在距起点 1 米处。[测试输出](C:/Users/26349/Documents/SkillStudioDev/loadout/traverse/regression.txt)

此接口把“身后”解释为沿所选方向越过对手半径的远侧，移动目标按传入帧取位。角色圆柱用于排除穿身落点占用；回程按锚点直线限距。脚底最终贴地、途中的地图碰撞、动画播放和工作台验收属于宿主接线范围。
