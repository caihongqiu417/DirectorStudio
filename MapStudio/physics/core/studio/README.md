# 离线镜头工作台

最新[七镜头工作台](../project/DELIVERY.md)支持持物与收手避让、脚尖和箱子重叠提示、换路线及两段承重排练。

## 五镜头版

先打开[导演作品版](~/Documents/ZaojingReview/CinePhysics-1213/core/studio/director02.html)。可另存导演作品，查看松手后落地和贴坡联动。见[接线、操作和限制](../project/README.md)。

## 四镜头版

新版本整合造境浅滩、导演片场两条交接与动捕坐起。直接打开[四镜头版](~/Documents/ZaojingReview/CinePhysics-1213/core/studio/ensemble.html)或[双栏审片页](~/Documents/ZaojingReview/CinePhysics-1213/core/studio/review04/index.html)。[多镜头复现与边界](ENSEMBLE.md)补充了走位、撤销、重开、松手和缓存试验。

## 早期单镜头版

[直接打开工作台](~/Documents/ZaojingReview/CinePhysics-1213/core/studio/workbench.html) · [正反面整段](~/Documents/ZaojingReview/CinePhysics-1213/core/index.html) · [接线与结果](../README.md)

用桌面 Chrome 或 Edge 打开本机 HTML，不需要服务或端口。镜头、离线求解器和原版视口缓存都嵌入页面。导入文件只在当前页面处理。可以单独拷贝工作台，另存镜头时保存的是 `cine/take@1` 源数据。另存不会带走历史或左栏对照，重新打开时以打开的文件作为原版。关闭前请另存。

## 编辑一段表演

1. 点“落座”或输入方向键逐帧。凳面从 38 改为 48 厘米，计算预览。在落座帧比较骨盆、手、脚和凳腿。按空格回放。在反面看帘布，关掉布料看动作。
2. 确认试拍结果后可另存。点“撤销预览”检查撤销结果，再确认才回退。点“重做预览”后也可以放弃。最近三个已确认版本按完整工程内容匹配缓存，打开其他工程时清空。超出范围会重算。
3. 从原版分别试拍。球的 X 偏移填 72 厘米，帘布的 Z 偏移填 −55 厘米，观察轨道上的接触记录。点“碰物”可以跳到首次碰球附近。第 12 帧选“这一帧推一下”，Y 输入 0.65 牛·秒。这条指令只在选定帧作用一次，之后运动由刚体计算。
4. 工程中按 `systems.rigid.bodies` 的动态模式列出物件，按 `systems.cloth.items` 列出未绑定演员或刚体的布料与绳索。输入是相对当前已确认版本的世界偏移。资产名和例片帧号只在测试与内容中使用。

## 复现

先按 [SDK](../../README.md) 准备依赖和[主线镜头](../README.md)。从 `MapStudio/physics` 执行，额外构建依赖只装到新输出目录。浏览器复核脚本需要本机已安装 Chrome 或 Edge，测试输入使用坐起示例。

```powershell
$core = "$HOME/Documents/ZaojingReview/CinePhysics-1213/core"
$out = "$core/studio-$([Guid]::NewGuid())"
New-Item -ItemType Directory -Path $out | Out-Null
$env:TEMP = $env:TMP = $out
$env:MAP_DIST = $out
$env:npm_config_cache = "$core/npm-cache"
npm install --ignore-scripts --no-audit --no-fund --prefix $out @noble/hashes@1.8.0 buffer@6.0.3 esbuild@0.27.4
node core/studio/build.mjs "$core/bench02/original.take.json" "$out/workbench.html"
node core/studio/check.mjs "$out/workbench.html" "$out/test"
```

[打包器](./build.mjs) 将原版用 Node SDK 重算后压缩。浏览器用 [Worker](./worker.mjs) 调相同六个模块和同版本 Rapier WASM。用 [适配层](./compat.mjs) 补全同步 SHA-256 和字节数组，读取编译好的场景。原始 `.directorpack`、`.zaojing` 和动作轨通过 [bindTake](../bind/README.md) 等宿主接口转换。页面不读取宿主文件系统或工程路径。

[无缓存复测](~/Documents/ZaojingReview/CinePhysics-1213/core/studio/release/log.json) 完成抬凳、确认下载、重算撤销与重做、放弃、移球、单帧施力、移帘、取消计算和从下载文件重开。比较第 110 帧两栏像素，检查第 11 帧未被第 12 帧的施力影响。另有[缓存复测](~/Documents/ZaojingReview/CinePhysics-1213/core/studio/cached/log.json)和[实际另存的文件](~/Documents/ZaojingReview/CinePhysics-1213/core/studio/cached/confirmed.take.json)。时间随 CPU 负载明显变化。秒数为求解及提取视口数据，复核脚本中的 previewMs 包含按钮与界面等待。

## 边界

- 这是骨架、盒、球、三角布片、绳段、草地与土壤的 CPU 审片视口，需至少有完整人形骨架或布料。水面、专用机械、复式碰撞体及最终蒙皮请在各专项片或宿主查看。页面不自动生成握持意图、布片拓扑或服装。接触标记来自已启用的求解器，未配置的碰撞对不会报告。
- `metadata.controls` 中的 `{id,label,key,legs}` 指定可调支撑面、显示名称、当前高度的元数据键及竖直盒状支柱 ID。位姿和代理尺寸随改动一起更新。请用编辑器标明配对关系。勿将带动画的物件、斜撑、网格或多部件装配当作直立支柱。已有轨道的物件不能在这里直接平移。
- 预览按钮不会覆盖主镜头，正在计算时可放弃。检查点用于同一版本的倒放和回拖。新改动使用独立的求解器从头重算。缓存播放速度无法说明引擎的实时物理帧率。离线页仅作本机验收，对外分发前需核对嵌入依赖的许可证、动捕和工程素材授权。
