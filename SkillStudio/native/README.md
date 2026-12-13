# 单次施放内核

浏览器、Node 和本机程序使用同一份 C++20 实现。源码见 [skill.cpp](skill.cpp)，C ABI 见 [skill.h](skill.h)，无第三方运行库依赖。浏览器随附的 [runtime.wasm](../public/runtime.wasm) 只含内核，导入表为空，无文件或网络操作。另有 [Unity C# 接入](../adapters/Unity/README.md)、[Unreal C++ 接入](../adapters/Unreal/README.md) 和 [三端实测](hosts.md)。

可复拍的三维特效另见 [动态几何缓存](../adapters/geometry/README.md)。缓存供固定演出使用，运行时改变走位、目标或技能参数后需重新求值。

## 从源码构建

在 SkillStudio 目录运行，以下命令以 Windows x64 为例。使用 CMake 3.20 以上和 Visual Studio 2022 C++ 工具。示例用 C 调用动态库，采样 91 帧，检查飞行、首次接触、两层触发和过期。

```powershell
cmake -S native -B native/build -G "Visual Studio 17 2022" -A x64
cmake --build native/build --config Release
ctest --test-dir native/build -C Release --output-on-failure
```

WASM 由 [Zig 0.14.1](https://ziglang.org/download/0.14.1/release-notes.html) 的 C++ 前端构建。Windows x86_64 工具链压缩包 SHA-256 为 `554f5378228923ffd558eac35e21af020c73789d87afeabf4bfd16f2e6feed2c`，可对照 [官方索引](https://ziglang.org/download/index.json)。把 ZIG 环境变量指向 zig.exe，或将 zig 放在 PATH。下列命令重新编译并打印模块摘要，再用已安装工作台依赖的 Node 运行回归。

```powershell
node native/build.mjs
node --import tsx --test tests/runtime.test.ts
```

## 调用约定

- C 宿主先检查 `sk_abi() == SK_ABI`。传入只读施法数据、1 至 64 名角色的快照、从起势算起的秒数和调用者持有的 SkFrame。不同线程分配各自的输出，避免每帧重新分配。返回 SK_OK 后只读各 count 范围内的记录。示例见 [example.c](example.c)。
- TypeScript 调用 `await createRuntime()` 从网页同级加载 runtime.wasm，Node 传入文件字节。随后调用 `sample(skill, entities, time, origin, aim)`。每次调用返回独立快照，可回拖或跳帧。contacts 包含本次施放到当前时刻的全部接触，消费一次性声音时按施放、shot 和 target 去重。
- 多发技能可在第六个参数传入世界坐标数组 origins，每个点取自动画在 release + i × interval 时刻的实际挂点，已包含角色位移。下标从零开始，未覆盖的后续发次沿用默认平移。C 接口为 `sk_sample_origins`，原有入口保持兼容。
- 右手系，Y 向上，距离米，速度米每秒。entities[0] 是施法者，pos 是首发时的地面脚底点，origin 是同一时刻的手部挂点，后续发射随施法者平移。实体用直立胶囊近似。此处检测的是技能范围触发，不测蒙皮表面，不计算伤害。跨施放的状态合并、冷却和角色动画由调用者处理。
- 首发时按脚底水平距离筛选。队友不含自己，最密集按范围内同类邻居数排序，平局按距离及编号，后续发射循环分配。目标高度为身高的 55%。无候选时向 aim 飞行。地面落点限制到 range，返回 target 为 -1 的事件，范围大于零时同时对附近敌方结算。免疫者保留接触，跳过状态。每枚对每个目标最多记一次。
- 普通飞行命中首个有效实体后停止，折返可穿过多个角色并回到随动挂点。弧线以直线距离除以 speed 计算单程时间，叠加抛物线高度和侧偏。侧向取水平向量 (dz,0,−dx) 归一化。环绕用四段三次曲线近似圆，自己环绕时从释放点过渡到以施法者为中心的轨道，持续 duration 秒。追踪每步朝移动目标中心转向。单枚最长飞行 120 秒。
- 状态从第一层计时，同一目标的后续层刷新整组到期时间，达到 stacks 触发并封顶，到期时移除。start 未生效时取首层时间，生效后取达到阈值的时刻。effect 为 none 时没有状态。命中后仍可读取逐渐缩短的拖尾，C 标记 ended，TypeScript 放在 tails。拖尾最长 2 秒。
- `sk_sample_motion` 额外接收与实体等长的 SkMotion 数组，TypeScript 会返回 motion。位置按输入速度积分，首发前从释放位置反推。冻结和定身暂停位移，减速取 0.5 倍，加速取 1.5 倍，沉默不改速度。distance 是从起势时刻累计到当前的路程。接触发生的步内按命中顺序积分效果，从下一步起使用修正后的位置计算每个弹体的追踪和接触。解除状态后从停留处继续移动。宿主用 motion.pos 作为脚底位置，按 motion.distance 采样步幅，勿在结果上再叠加一次原始速度。
- 接触的 secondary 字段标识扩散产生的次级目标，特效中心应取直接接触。trail 为零时活弹保留最后一个轨迹分段的两点供朝向计算，此时不绘制拖尾。

## 取样依据

参考 [Glenn Fiedler 的固定步长分析](https://gafferongames.com/post/fix_your_timestep/) 将轨迹按 120 Hz 计算后插值，显示帧率独立。借鉴 [Jolt Physics 的竖直胶囊求交](https://github.com/jrouwe/JoltPhysics/blob/master/Jolt/Geometry/RayCapsule.h) 和 [Box2D 的连续碰撞说明](https://box2d.org/documentation/md_collision.html)，对每个运动段在角色相对空间求首次进入时间，避免高速弹体跨过细小目标。曲线由 120 Hz 的线段近似。代码独立实现。

## 近身光弧与脚下法阵

`SK_ABI` 仍为 1，枚举末尾追加两种路径。结构大小、入口签名和原五种飞行值均保持不变。旧版二进制不认识 5 和 6，接入时请同时更新适配器、DLL 或 runtime.wasm。仅检查 ABI 号无法判断旧内核是否支持本扩展。

| 工程中的 pattern | 传给 SkCast.path | 取样方式 |
|---|---|---|
| 省略或 flight | 根据 path 取 0 至 4 | 沿用直线、弧线、追踪、折返、环绕 |
| sweep | SK_SWEEP（5） | 正面 160° 扇区 |
| field | SK_FIELD（6） | 脚下整圆 |

`action: "sweep"` 仅选择横扫动作。适配器应先读取 pattern，再决定是否使用 path。道具 prop 由宿主渲染。TypeScript、Unity 和 UE 的映射分别见 [runtime.ts](../sdk/runtime.ts)、[SkillRuntime.cs](../adapters/Unity/SkillRuntime.cs)、[SkillPath.h](../adapters/Unreal/Source/SkillReview/SkillPath.h)。

- 两种近身效果都用 `target = SK_SELF` 表示以本人为中心，编辑器默认 area 为 2.6 米。在 `release + i × interval` 秒对当前站位判定一次，共 count 次，i 从 0 开始。每次按移动中的施法者脚底重新定位中心。扇区的固定朝向取首发时 `aim − entities[0].pos` 在 XZ 平面的投影，重合时朝 +Z。挂点不参与半径、方向或接触时间。
- 目标脚底水平距离不超过 area 加目标半径，且两人竖直区间相交。扇区另检查目标中心方向与正面夹角不超过 80°。每次对符合条件的每位敌方各记一次接触。友方不参与，免疫保留接触、跳过状态。加速只给施法者本人。无状态时仍可用接触做反馈。全程无伤害结算。
- 每次接触的 shot 对应触发序号。命中位置取目标高度的 55%。没有接触对象时产生一条 target 为 −1 的记录，位置为施法者当前脚底。两个模式均无飞行体和尾迹，宿主应按时间和施法者位置绘制光弧或法阵。是否命中以存在非免疫且 target 非负的接触为准。落空联动等到最后一次触发，不加飞行时间。
- 动画采样应保留末次触发后至少 1.2 秒，并留足 duration 与收势。时间线取动作结束和末次触发加 `max(1.2, duration)` 中的较晚者，再留 0.35 秒，向上取到十分之一秒。即使关闭状态图形也保留这段时间。

从 SkillStudio 目录运行以下测试。第一条直接用随附 WASM 按 24、30、60 fps 采样。第二条仅需 Windows x64、VS 2022 C++、CMake 和 .NET 10 SDK，输出到新目录。它构建新的 DLL，分别检查 UE 适配器的路径映射与 C ABI，以及 Unity 适配器的 C# 数据布局和 P/Invoke。独立测试用 System.Text.Json 和简单向量替代 Unity 设施，未启动两个编辑器，不覆盖 UE JSON 解析、角色道具和图形渲染。

```powershell
node --import tsx --test tests/area.test.ts
$output = Join-Path $env:TEMP ('SkillArea-' + [guid]::NewGuid().ToString('N'))
./tests/hosts-area.ps1 -Output $output
```
