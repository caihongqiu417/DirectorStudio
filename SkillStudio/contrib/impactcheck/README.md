# 力道、幅度和明暗的独立验收

在 SkillStudio 根目录运行以下命令。使用仓库已有 Node.js、TypeScript、tsx 和 `public/runtime.wasm`。测试输出目录为 `C:/Users/26349/Documents/SkillStudioDev/impact/impactcheck/`。

```powershell
$env:TSX_DISABLE_CACHE='1'
node node_modules/typescript/bin/tsc -p contrib/impactcheck
node --import tsx contrib/impactcheck/run.ts
```

最后一条命令默认读取协议增加前保存的 `baseline-k6KbqV`。四份工程沿用上一轮从空工程创建并采用的原创五节点样例，覆盖两种施法者、1 米和 9 米站位，以及旧有绽放开关的开、关值。换机时可以带上这个目录，并把其路径作为 `run.ts` 的首个参数。也可运行 `node --import tsx contrib/impactcheck/baseline.ts` 生成新的无表现字段对照工程。新生成的摘要记录该次运行的 SDK 版本。

`index.ts` 导出 `runImpactChecks(runtime, project, entry, node)`。调用者传入真实的 `createRuntime(bytes)`、工程、播放入口和要改单项表现的节点。测试通过 `modify` 写入 `Skill.expression`，比较全工程差异及八组设置下的运行结果。原有布尔字段 `Skill.impact` 控制绽放开关。`editComposition`、`liveInputs` 分别检查预编排副本和带时间戳的换绑输入。

`probe.ts` 逐帧记录动作时间、挂点、范围、接触、位移、状态和弹道分层，在起手、出手、接触和结束的前后一微秒补采，并逆序回拖。顺序播放使用固定的 CPU 挂点，实时输入使用 SDK 默认挂点。视口原速的动作幅度、墨黑主体和有色边缘由主线在真实角色和镜头下复核。`run.ts` 从磁盘读取实际工程，经工作台 `openProject(File)` 和全新 WASM 实例重开，写出机器可读结果和可继续改的工程。
