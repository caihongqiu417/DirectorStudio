# 离线演员工作台

[使用说明](GUIDE.md) · [演员接口与来源](../README.md) · [当前实测](../STATUS.md)

`build.mjs` 用仓库内已有的 [esbuild](https://github.com/evanw/esbuild)（MIT）打包单个 HTML，无服务器、无外部资源。计算在本地 Web Worker 中完成，主线程复用片场 core 的 CPU 深度栅格和编辑会话。预览、撤销与重做共享一次确认流程。移动不同滑杆仅改变对应参数。导出按已确认值重算，防止误用放弃的预览。`check.mjs` 使用已有 [Playwright](https://github.com/microsoft/playwright)（Apache 2.0）和本机 Chrome 或 Edge 离线测试。

## 工程和接线

- `cine/actor-edit@1` 存储 name、credit、fps、raw、rig、surfaces、edit。raw 是世界米制 19 关节序列，surfaces 是捕捉时的参考盒。edit 包含座面顶高 height、世界偏移 x 和 z、绕 Y 转角 yaw 以及 enabled。走位让演员与参考接触窗同步变换，实际道具在水平面固定。改高会平移全部支撑盒。工作台单演员、单组水平坐靠道具，盒体可绕世界 Y 旋转。
- `cine/take@1` 供共享时间线重算。把工作台导出的 JSON 传给 `createTake(take,{actors:createSystem})`，用 `at(tick)` 获取帧，结束时 `dispose()`。BVH 只保存演员姿态，不能携带参考盒、支撑计划或撤销记录。工作台可导入 .actor.json 和兼容的 .bvh。文件大小上限 64 MiB，单段最多 18000 作品帧。长片内存随帧数增长，未验证上限处的交互速度。
- [requestAnimationFrame](https://developer.mozilla.org/en-US/docs/Web/API/Window/requestAnimationFrame) 按时间取作品帧。交互播放可能受主线程忙碌而跳帧。录屏按帧驱动真实浏览器视口，逐张送入单线程 FFmpeg，保留全部作品帧。不能从录屏倒推机器实时渲染能力。
- 支撑计划、身体代理及独立复核按真实数值测量。显示人体使用 core 的简化绘制半径。家具腿、相机阴影与屏幕像素不参与求解。复核窗保留速度变化、卸力后近距等提示，便于定位到具体帧。

## 复现

已测试 Node 24。使用仓库根目录的 PowerShell。为避免覆盖证据，请在 C 盘新建独立实验目录，设置 ACTOR_HOME 并放入 CMU 文件，来源与哈希见[演员说明](../README.md)。下面的 `$r` 指向该独立目录。已有记录的 HTML 位于 `production`，CLI 样本位于 `production/release`。

```powershell
$a = 'MapStudio/physics/actors'
$r = $env:ACTOR_HOME
$p = Join-Path $r production
New-Item -ItemType Directory -Path $p -Force | Out-Null
$env:TMP = $p
$env:TEMP = $p
$env:PYTHONDONTWRITEBYTECODE = '1'
$env:NODE_DISABLE_COMPILE_CACHE = '1'
$env:OPENBLAS_NUM_THREADS = '1'
$env:OMP_NUM_THREADS = '1'
$env:UV_THREADPOOL_SIZE = '1'
$env:GOMAXPROCS = '1'
$env:ACTOR_REPORTS = "$p/release"
$env:MAP_DIST = "$p/release/independent"
Copy-Item -LiteralPath "$r/14.asf","$r/14_31.amc" -Destination $p
$env:ACTOR_HOME = $p
node "$a/review.mjs" init
node "$a/review.mjs" run release
$env:ACTOR_HOME = $r
New-Item -ItemType Directory -Path $env:MAP_DIST -Force | Out-Null
node "$a/audit/baseline.mjs" "$p/release"
node "$a/workbench/stress.mjs"
node "$a/export/verify.mjs" "$p/release" "$p/release/bvh" back low original | Tee-Object -FilePath "$p/release/exports.txt"
node "$a/workbench/build.mjs"
$env:ACTOR_RECORD = '1'
node "$a/workbench/check.mjs"
node "$a/workbench/samples.mjs"
```

`check.mjs` 用本机浏览器，也可设置 CHROME 指定路径。ACTOR_RECORD 不设时跳过逐帧视口录制。浏览器检查覆盖离线启动、调高、逐帧定位、全片复核、放弃并导出、快速连改、确认、撤销、重做、保存、重开、BVH 与共享时间线 524 帧对照、导回及小屏宽度。

测试中的 `sampling/real.test.mjs` 和 `audit/audit.test.mjs` 还使用已有的第一版只读基线 `$r/final`。完整运行时使用项目已归档的 ACTOR_HOME，ACTOR_REPORTS 指向本轮 release。在没有第一版基线的新环境，运行基础测试时不设置 AUDIT_SOURCE，跳过 sampling/real.test.mjs。其他脚本只依赖上面准备的源动作与仓库已有资源。

```powershell
$env:AUDIT_SOURCE = "$r/final"
node --test --test-concurrency=1 --test-reporter=spec "$a/actors.test.mjs" "$a/hands.test.mjs" "$a/transaction.test.mjs" "$a/sampling/sampling.test.mjs" "$a/sampling/real.test.mjs" "$a/export/export.test.mjs" "$a/audit/audit.test.mjs" "$a/workbench/model.test.mjs" | Tee-Object -FilePath "$p/release/tests.txt"
$env:ACTOR_HOME = $p
python -B "$a/playblast.py" release original high --name edit --watch --inspect 69 73 193 332 438
foreach($set in @(
  @{n='reverse';v='reverse';clips=@('original','high','moved')},
  @{n='back';v='orbit';clips=@('back:raw','back')},
  @{n='stride';v='fixed';clips=@('walk:raw','walk','avoid')},
  @{n='jump';v='fixed';clips=@('jump:raw','jump')},
  @{n='response';v='fixed';clips=@('pass:raw','pass')}
)){
  $clips = $set.clips
  python -B "$a/playblast.py" release @clips --name $set.n --view $set.v
  python -B "$a/playblast.py" release @clips --name $set.n --watch
}
$env:ACTOR_HOME = $r
python -B "$a/workbench/package.py"
```

压缩包、独立审计和 BVH 回读报告拒绝覆盖已有同名结果。浏览器脚本只把测试输出写到 ACTOR_HOME 下的 production。
