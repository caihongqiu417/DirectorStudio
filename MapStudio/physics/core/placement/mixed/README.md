# 浅滩走戏 · 挡板、挂布、周转箱和水面

查看挂布离手后的完整余势，请打开[124 帧长版](./LONG.md)。以下保留原来的 48 帧试验。

工作台打开 `C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/placement/mixed/run-WeDH5I/original.take.json`。选“走位 · 演员”，偏移填 `[0,0,0.75]` 米，转角为零。预演、确认、撤销。原版和换位均为 24 帧每秒，共 48 帧。只读输入为上级目录输出的 `run-f9wx11/dock-original.take.json`。

| 接触与反应 | 原版 | 沿 Z 轴偏移 0.75 米 |
| --- | --- | --- |
| 挡板 | 左手和左前臂第 13 至 15 帧推动，最终转到 91.8° | 无推力，最终 0° |
| 挂布 | 第 25 至 45 帧接触，末端距初始位置最大 432.5 毫米 | 没有演员接触，仅重力下垂，最大 19.7 毫米 |
| 箱子 | 第 7 帧入水，箱心终点 X 为 2.077 米 | 第 7 帧入水，第 8 至 40 帧受演员推动，箱心终点 X 为 2.670 米 |
| 水面 | 48 帧均有演员触水，最大波峰 18.11 毫米 | 48 帧均有演员触水，最大波峰 16.23 毫米 |

[run.mjs](./run.mjs) 给原工程的镜头副本增加固定立柱、横梁、被动铰链挡板和 100 顶点的布带。每帧由同一条时间线推进，刚体每秒至少 144 步，布每秒至少 240 步。没有编排触发帧或主动电机。接触按关节代理在当帧的位置求得。布带上边固定，演员碰撞体驱动布带，没有布带对人体的反推。运行中不改造境地图。

- 每版 `*.take.json` 都从磁盘重开，再以 24、0、47 的顺序回拖核对整帧数据。`*.trace.json` 是逐帧记录，`report.json` 是汇总。三个版本均通过。原版和撤销全部帧摘要一致，独立复跑目录 `run-AkSKns` 与首轮的汇总文件逐字节相同。
- [studio.mjs](./studio.mjs) 用工作台的 `edited`、`forViewport` 和 `bake` 复核。换位版与工作台生成的工程完全相同。两版每帧都有挡板、两根立柱、横梁、原箱体、布面和 68 × 68 水面。工作台的“碰物”按接触对统计，原片有 4 帧，其中 3 帧对挡板的冲量超过 0.0000001 牛秒。布接触按子步统计 21 帧，帧末仍接触 20 帧。详见 `studio.json`。
- 原片铰轴最大漂移约 0.005 毫米，布结构边最大拉伸 5.34%，布与骨段代理间最大残余穿入约 0.004 毫米。没有用尽布料细分预算。帧号从 0 起。
- 未完成完整回落验证。第 45 帧布刚脱离，原动作仅余两帧。当前镜头只验证代理接触，未验证蒙皮、布对挡板的碰撞和真实坡底。源工程道路 `n_ymqnif` 缺可画的碰撞体，工作台跳过该道路。报告中的失败数组只收录脚本实际检查的断言。

## 重跑或调整摆放

在仓库根目录运行。每次产生新的独立目录。可复制 `layout.json`，再把输入镜头路径和布局文件路径依次传给 `run.mjs`。挡板和布架 X、Z 相对水域中心，Y 为世界高度，均以米计。参数 `mass` 为挡板千克数，`move` 为演员偏移。可在工作台直接调整手边箱子、移动挂布、给挡板施加冲量。整体移动装配时通过布局文件保持立柱、横梁和固定点对齐。换布局后若原先的碰撞条件不再成立，脚本会把差异写入报告并以失败退出。

```powershell
$root = "$HOME/Documents/ZaojingReview/CinePhysics-1213/core/placement/mixed"
New-Item -ItemType Directory -Path $root -Force | Out-Null
$env:TMP=$env:TEMP=$root
node MapStudio/physics/core/placement/mixed/run.mjs
if ($LASTEXITCODE) { throw '请查看本次 report.json' }
$out=(Get-ChildItem $root -Directory -Filter 'run-*' | Sort-Object CreationTime -Descending | Select-Object -First 1).FullName
node MapStudio/physics/core/placement/mixed/studio.mjs "$out"
```
