# 离线镜头工作台

在完整仓库的 `MapStudio/physics` 目录执行下面的命令。[示例镜头](../../../../StudioKit/showcase/physics.take.json) 包含双人牵绳动作，30 帧/秒，共 176 帧。重新构建会更新 `dist/studio.html`。

```shell
npm ci
npm run build:studio
```

用桌面 Chrome 或 Edge 打开本机 HTML，不需要服务或端口。镜头、离线求解器和原版视口缓存都嵌入页面。导入文件只在当前页面处理。可以单独拷贝工作台，另存镜头时保存的是 `cine/take@1` 源数据。另存不会带走历史或左栏对照，重新打开时以打开的文件作为原版。关闭前请另存。

在“走位 · west”中把 X 改成 3 厘米，计算预览，播放时比较左右两栏。确认后可以撤销、确认回退、重做，再另存并打开副本。重开后以新位置为原版，旧工程的历史会清空。

## 接入统一工程

同源宿主在页面脚本运行前设置 `window.__directorStudio = true`。等待子窗口的 `directorEditor` 可用后调用以下接口。宿主应先确认整个工程的替换，再调用 `open`。

- `status()` 返回 `{busy, pending, edited}`。前两项分别表示正在计算和待确认预览。`edited` 比较当前已确认内容与启动或最近一次宿主导入的内容。读取快照不会清除该标记。
- `await save()` 返回已确认镜头的 UTF-8 JSON 字节。仅保存 `cine/take@1` 源数据。
- `await open(bytes)` 接收 `Uint8Array`，等待 Worker 完成求解和显示。文件损坏、计算失败或取消时会拒绝此次操作。已有待确认的预览或正在计算时，保存和替换都会被拒绝。

柔性道具模式使用 [cloth/workbench.html](../../cloth/workbench.html) 及其两场、四场排练 JSON。两种工程应分开保存。若有统一地图工作台和 Chrome，可在 `MapStudio` 执行 `npm run build` 后运行 `node tests/director-editor.mjs` 复核三种格式。浏览器位置可由 `ZAOJING_BROWSER` 指定。

## 导演作品副本

在“打开作品或镜头”中选择 .directorpack。独立道具模式支持单件未绑定演员的 GLB 道具。把它放在地面上方并指定松手帧，计算预览、确认后可另存作品副本。含已有运动轨的独立道具按作者关键帧只读播放。需要演员、交接或场景约束的工程，须先在制作环境准备与作品哈希匹配的采样镜头，作为额外镜头一起构建。默认示例不含这些采样。无法匹配时，工作台会保留当前镜头。

统一工程仍用 cine/take@1 镜头 JSON 保存。导入导演作品后，镜头内含原作品和附件。对外分享前请确认素材授权及内容。带地形步行采样的镜头修改走位时，脚下高度跟随已采样地面，须保留对应的原始平地动作。专项脚本的输入、实测结果见 [贴坡](../grade/live/README.md) 和 [独立 Player 回读](../project/player/README.md)。

## 使用自有镜头

可以另行指定一个主镜头和若干可切换镜头。下面的命令依赖本目录 [SDK](../../README.md) 中已安装的开发依赖，输出路径需为新文件。

```shell
node core/studio/build.mjs my.take.json workbench.html another.take.json
```

以下操作需要带凳子、球和帘布的[坐起示例](../README.md)。

1. 点“落座”或输入方向键逐帧。凳面从 38 改为 48 厘米，计算预览。在落座帧比较骨盆、手、脚和凳腿。按空格回放。在反面看帘布，关掉布料看动作。
2. 确认试拍结果后可另存。点“撤销预览”检查撤销结果，再确认才回退。点“重做预览”后也可以放弃。最近三个已确认版本按完整工程内容匹配缓存，打开其他工程时清空。超出范围会重算。
3. 从原版分别试拍。球的 X 偏移填 72 厘米，帘布的 Z 偏移填 −55 厘米，观察轨道上的接触记录。点“碰物”可以跳到首次碰球附近。第 12 帧选“这一帧推一下”，Y 输入 0.65 牛·秒。这条指令只在选定帧作用一次，之后运动由刚体计算。
4. 工程中按 `systems.rigid.bodies` 的动态模式列出物件，按 `systems.cloth.items` 列出未绑定演员或刚体的布料与绳索。输入是相对当前已确认版本的世界偏移。资产名和例片帧号只在测试与内容中使用。

## 复现

浏览器复核脚本需要本机已安装 Chrome 或 Edge，测试输入使用坐起示例。

```powershell
$core = "$HOME/Documents/ZaojingReview/CinePhysics-1213/core"
$out = "$core/studio-$([Guid]::NewGuid())"
New-Item -ItemType Directory -Path $out | Out-Null
node core/studio/build.mjs "$core/bench02/original.take.json" "$out/workbench.html"
node core/studio/check.mjs "$out/workbench.html" "$out/test"
```

[打包器](./build.mjs) 将原版用 Node SDK 重算后压缩。浏览器用 [Worker](./worker.mjs) 调相同六个模块和同版本 Rapier WASM。用 [适配层](./compat.mjs) 补全同步 SHA-256 和字节数组，读取编译好的场景。原始 `.directorpack`、`.zaojing` 和动作轨通过 [bindTake](../bind/README.md) 等宿主接口转换。页面不读取宿主文件系统或工程路径。

[复核脚本](./check.mjs) 检查抬凳、确认下载、撤销与重做、放弃、移球、单帧施力、移帘、取消计算和从下载文件重开。比较第 110 帧两栏像素，检查第 11 帧未被第 12 帧的施力影响。时间随 CPU 负载明显变化。秒数为求解及提取视口数据，复核脚本中的 previewMs 包含按钮与界面等待。

## 边界

- 这是骨架、盒、球、三角布片、绳段、草地与土壤的 CPU 审片视口，需至少有完整人形骨架或布料。水面、专用机械、复式碰撞体及最终蒙皮请在各专项片或宿主查看。页面不自动生成握持意图、布片拓扑或服装。接触标记来自已启用的求解器，未配置的碰撞对不会报告。
- `metadata.controls` 中的 `{id,label,key,legs}` 指定可调支撑面、显示名称、当前高度的元数据键及竖直盒状支柱 ID。位姿和代理尺寸随改动一起更新。请用编辑器标明配对关系。勿将带动画的物件、斜撑、网格或多部件装配当作直立支柱。已有轨道的物件不能在这里直接平移。
- 预览按钮不会覆盖主镜头，正在计算时可放弃。检查点用于同一版本的倒放和回拖。新改动使用独立的求解器从头重算。缓存播放速度无法说明引擎的实时物理帧率。离线页仅作本机验收，对外分发前需核对嵌入依赖的许可证、动捕和工程素材授权。
