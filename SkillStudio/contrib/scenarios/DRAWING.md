# 画面连续追改与三线交叉复测

## 03:06 公共构建复测

2026-12-13，48937 的「技能蓝图 → 画一画」已通过范围追改链。磁盘 `dist/main.js` 修改时间 03:06:25，大小 2,119,704 字节。磁盘文件、首次 HTTP 响应及试验结束后的 HTTP 响应 SHA-256 均为 `bd32e18f1fc22a4b09d5b26cac0ad9da11d1f0f24379dbf54f02e2cec81be702`。01:49 验收所用包摘要开头为 `fe283469`。旧入口把同一句话生成蓄力晶翼，新入口已将实际落笔写入技能节点，并用圈的位置和半径求接触。[本轮机器记录](C:/Users/26349/Documents/SkillStudioDev/contrib/scenarios/public-build/0306-QzrqWd/build.json)

从已有三线样例打开内嵌标准工程，保留范围、击飞和旋转三个节点及原站位。在俯视镜头用鼠标画大圈并输入“蓄力的时候就亮这块，蓄完让里面的人飞一点”。用此前 A 作品的地面轮廓重画小圈，文字留空。最后输入“蓄力太久了”。范围节点 ID 全程为 `0e67d008-d1a1-4ff9-aefa-c18d4d17e031`，该组三次候选一起采用。下表帧号均从零计，工程 30 fps。

| 公共视口实测 | 笔迹点数 | 作用半径 | 蓄力等待 | 采样帧 | 接触及实际离地角色 |
|---|---:|---:|---:|---:|---|
| 大圈 | 77 | 1.112 米 | 0.78 秒 | 32 | 2、3 号 |
| 只用笔迹重画小圈 | 37 | 0.553 米 | 0.78 秒 | 32 | 仅 2 号 |
| 缩短蓄力 | 37 | 0.553 米 | 0.55 秒 | 25 | 仅 2 号 |
| 保存、建空工程、从磁盘重开 | 37 | 0.553 米 | 0.55 秒 | 25 | 仅 2 号 |

最后一句仅改变范围节点的 `release`。击飞分支和另一招持剑旋转逐项相等。工具栏撤销回到最初导入的三线标准工程，重做恢复已采用版本，下载数据与重开后的工程完全相等。模型请求计数为 0。[大圈实帧](C:/Users/26349/Documents/SkillStudioDev/contrib/scenarios/public-build/0306-QzrqWd/wide.jpg) · [小圈实帧](C:/Users/26349/Documents/SkillStudioDev/contrib/scenarios/public-build/0306-QzrqWd/narrow.jpg) · [重开实帧](C:/Users/26349/Documents/SkillStudioDev/contrib/scenarios/public-build/0306-QzrqWd/reopened.jpg) · [可继续修改的标准工程](C:/Users/26349/Documents/SkillStudioDev/contrib/scenarios/public-build/0306-QzrqWd/field.skillproject)

**仍需接力的是旧笔迹作品的导入。** 在新构建直接打开 `three-lines.gesture.json`，仍提示“文件格式或参数不匹配，当前工程已保留”。本轮经内嵌标准工程导入、在公共视口重画后才得到上述结果。范围按拟合的圆心与半径求值。本次只测大圈、小圈和蓄力追改，未重验剑尖编辑、任意凹形区域或其他引擎。

复跑时在 SkillStudio 根目录执行 `node contrib/scenarios/public-build-check.mjs`。脚本校验当前服务包摘要，在临时 Chrome 上用软件 WebGL，JPEG 实帧、工程和 JSON 均写入本任务的 C 盘目录。首轮通用 UI 脚本曾在等待按钮可点击和自动播放状态时超时，上表取自改用明确作品帧采样后完整通过的复测。[轻量复测源码](public-build-check.mjs)

## 01:49 基线

以下记录对应 01:49 基线。按玩家原话实际画、改、取消、采用、保存和重开。独立笔迹页能完成缩圈、缩短蓄力和局部重画剑尖。基线工作台在空工程上没有把圈画变成对应技能。[完整工作台与笔迹页实测 JSON](C:/Users/26349/Documents/SkillStudioDev/contrib/scenarios/drawing-review/take-NEnNIP/results.json) · [三线同一作品实测 JSON](C:/Users/26349/Documents/SkillStudioDev/contrib/scenarios/drawing-review/cross-a4LPWy/cross-results.json)

## 从空工程画出来的两招

| 操作 | 独立笔迹页的结果 |
|---|---|
| A 画地面范围，输入“蓄力的时候就亮这块，蓄完让里面的人飞一点” | 原圈覆盖 2、3 号，两人第 44 帧都离地。重画小圈后只有 2 号离地。放弃可恢复大圈及两人的结果，采用后只有轮廓坐标改变 |
| 在小圈预览后说“蓄力太久了” | 等待从 1.20 秒缩到 0.78 秒。相同站位下，第 32 帧从全部着地改为仅 2 号离地。完整文档比较只改变该节点的两处等待记录。重新打开得到同一结果 |
| B 在施法者旁画圈，说“我想这么转” | 同一件作品里新增可选的持剑旋转节点，原有地面范围完整保留。“想要速度更快”未匹配到所选道具。用旋转速度控件把 2.4 改为 3.6 弧度/秒后继续验收 |
| 在第 4 帧圈住剑，重画剑尖，说“这把再大点” | 剑尖局部 x 从 1.48 米延至 2.10 米。转速仍为 3.6 弧度/秒，作用半径仍为 1.30 米。换位把两个对手分别放在离中心 1.15、1.95 米处，两种剑长均只命中内侧对手。这个换位判定使用同一作品的公开运行接口 |
| 只画、取消、保存与重开 | 空工程在地面画笔模式下只落笔即可生成可取消预览。仅重画剑尖与加上“这把再大点”得到相同视口像素。取消恢复原帧、原轮廓和全部节点，采用并从磁盘重开恢复新帧和新轮廓 |

实际保存的作品可在独立入口用“重开作品”打开。B 文件也保留 A 的地面范围和击飞节点。录像使用独立预览画布缓存后按 30 fps 编码，A 为 61 帧，B 为 91 帧。[独立笔迹页](http://127.0.0.1:49162/ink.html) · [A 作品](A-short.gesture.json) · [A 原速回放](C:/Users/26349/Documents/SkillStudioDev/contrib/scenarios/drawing-review/take-NEnNIP/A-short.mp4) · [B 作品](B-long.gesture.json) · [B 原速回放](C:/Users/26349/Documents/SkillStudioDev/contrib/scenarios/drawing-review/take-NEnNIP/B-long.mp4)

## 手势、意图和笔刷放进同一作品

交叉输入取手势线 `gesture/ink/field.gesture.json` 的地面范围、演员及击飞连线，取笔刷线 `brush/redraw/B2-long-tip.contours.json` 的实画剑轮廓，取意图线 `intent/B-fast.skillproject` 的旋转技能。此处是验收用的显式合并。将轮廓副本绑定到意图节点 ID，剑的局部顶点照原样保留。初始转速以意图工程的 1.5 圈/秒乘 2π 换算给轮廓层，两边采用同一 2.8 米作用半径。[三线起始作品](three-lines.gesture.json) · [组装与复测源码](cross-drawing.mjs)

- 在手势页对这个范围说“蓄力太久了”，等待从 0.78 变为 0.507 秒。第 20 帧仅 2 号离地，剑节点和轮廓均保持原值。采用后 Ctrl+Z，再保存读取，等待仍为 0.507 秒。该页的取消只作用于未采用预览。[第 20 帧](C:/Users/26349/Documents/SkillStudioDev/contrib/scenarios/drawing-review/cross-a4LPWy/combined-A-short.png)
- 在意图页打开同一作品的标准工程部分，选择旋转节点，说“想要速度更快”。从 1.5 改为 2 圈/秒。第 18 帧圈住实际显示的刀身，从剑柄画到新剑尖并说“这把再大点”。可见剑身倍率从 1 到 1.42。取消恢复转速已改、剑长未改的版本。再次采用并重开，半径仍为 2.8 米，范围节点、击飞节点和演员等字段逐项一致。SDK Session 对这两个标准工程候选分别采用、撤销和重做也通过。[原剑](C:/Users/26349/Documents/SkillStudioDev/contrib/scenarios/drawing-review/cross-a4LPWy/intent-before.png) · [加长后](C:/Users/26349/Documents/SkillStudioDev/contrib/scenarios/drawing-review/cross-a4LPWy/intent-after.png)
- 将意图页刚保存的标准工程放回原作品，再在手势页打开。第 18 帧的画面哈希与修改前完全相同。标准工程的转速、倍率已变，独立轮廓层仍保存初始转速和顶点。两个入口分别通过的修改没有共同的回放结果。[交叉重开输入](C:/Users/26349/Documents/SkillStudioDev/contrib/scenarios/drawing-review/cross-a4LPWy/combined-after-intent.gesture.json) · [重开前](C:/Users/26349/Documents/SkillStudioDev/contrib/scenarios/drawing-review/cross-a4LPWy/gesture-before-intent.png) · [重开后](C:/Users/26349/Documents/SkillStudioDev/contrib/scenarios/drawing-review/cross-a4LPWy/gesture-after-intent.png)

## 完整工作台与最短复现

完整工作台使用 48937 端口的真实页面和 Chrome 软件 WebGL，在独立浏览器上下文从空工程操作。原话请求走服务已有的 offline 参数路径，机器上的模型没有参与该项测量。原口语与交叉复测两次读取的 `main.js` SHA-256 均为 `fe2834694dff3ffe66a726ee26fb9134a73379df81e0103cce8af8497946b9cb`。结论对应这个实际提供的构建。

| 入口和节点 | 最短复现 | 观察与待接力处 |
|---|---|---|
| 完整工作台「AI 与精修」，空工程 | 地面画圈并输 A 原话。另开空工程，在角色旁画圈并输“我想这么转” | 单独落笔均无候选。A 只得到三发蓄力晶翼，缺少圈形范围及击飞节点，追改后首发仍为 0.8 秒。B 提示无法识别，画面里没有可继续圈选的剑。需要把当前帧、节点、笔迹和原话一并送入候选入口 |
| 完整工作台「打开工程」，A 范围节点 | 打开 A 笔迹作品，或单独打开其内嵌标准工程，定位第 32 帧 | 笔迹文件报格式不匹配。A 的标准工程可以打开，但该帧接触目标为 −1、没有人离地；独立页同帧为 2 号离地。需要让保存协议、范围绘制、接触求值读取同一轮廓 |
| 完整工作台「打开工程」，三线混合作品 | 打开三线作品，或打开意图追改后导出的 `combined-long.skillproject` | 本次构建对两个文件均报“文件格式或参数不匹配，当前工程已保留”，空工程仍为零节点。新版入口需用这两个原始文件分别重验 |
| 独立手势页，刚采用的范围节点 | 打开三线起始作品，选范围，说“蓄力太久了”，采用，移出输入框焦点，按 Ctrl+Z 并保存 | 未恢复上一版等待。需给玩家可操作的整份作品撤销，覆盖标准工程、笔迹和选区 |
| 独立手势页，旋转节点 | 选中转剑，说“想要速度更快”，点击只预览文字 | 提示无法映射到选中对象。独立意图页对同一口语能识别。接入时需沿用当前节点解释“速度” |
| 手势页与意图页，混合作品的同一把剑 | 按上节修改，保存标准工程并在笔迹作品中重开，第 18 帧与原版对比 | 标准工程的转速和可见尺寸已变，笔迹页像素未变。需让该节点的候选、采用、撤销、保存和两边采样共用同一版参数 |

补充操作细节：空工程首次只画范围再取消，当前工具停在“重画整个轮廓”。此时尚无对象，直接下一笔会得到“选中的对象已不存在”。切回“画地面范围”可继续。

## 复跑

在 SkillStudio 根目录使用现有 Node、tsx、esbuild、playwright-core、Chrome、FFmpeg。两个命令均记录每次新运行的 C 盘目录。存在上述验收缺口时退出码为 1。第一个命令访问现有完整工作台，同时在 49236 以原手势演示源码构建独立页。第二个命令使用已经运行的 49161 意图页、49162 手势页和 48937 工作台。

```powershell
$env:TSX_DISABLE_CACHE = '1'
node --import tsx contrib/scenarios/drawing-review.mjs
node --import tsx contrib/scenarios/cross-drawing.mjs --fixture
```

省略 `--fixture` 会重新读取三条线在 C 盘已有的三个原始样例。若主线提供了新构建，可把 `SCENARIOS_WORKBENCH` 设为它的本机 URL 后运行同一组探针。原始手势、鼠标输入、节点和文件比较分别见 [工作台探针](drawing-review.mjs)、[独立页验收](drawing-demos.mjs)、[玩家原话与输入操作](drawing-inputs.mjs)。画面及临时帧保存在本任务的 C 盘目录。样例和画面均来自三个现有项目模块的实际编辑，使用其原有许可和素材。
