# 剧情物理试拍与审片包

从 `~/Documents/ZaojingReview/CinePhysics-1213/core/project/kit-IGLW1w/review/index.html` 进入，或将同级外层的 `review.zip` 完整解压。页面可逐帧、半速、切正反面和打开七镜头工作台。按钮下有两份原作与七份可编辑的导演副本。页面和作品仅在本机交付，仓库收录生成器、接入代码、检查脚本与说明。

## 先看收手

在第一组点第 29 帧，左边为已经调整持物的试拍，右边再让接方收手。随后切反面并播放完整的 52 帧。进入工作台，选“青釉杯”镜头，再选“双手避让”。原动作、持物避让、双手避让可分别检查。确认后另存副本，撤销需再确认。影片采用实测蒙皮重绘和关节示意，屏幕上的代理不表示完整角色表面。

- 第一轮[持物避让](REHEARSE.md)将两件道具与四只手的相交三角面配对累计从 215 降到零。杯第 29 帧还有两只手的手指相交。
- [收手复核](early/README.md)只调整接方的手腕。第 26 至 33 帧有变化，第 29 帧手间 143 对相交降为零，最小间隙 0.512 毫米。掌垫离握点约 132.79 毫米，接手落空。接收手单帧最大世界转角约增 0.09°，相对前臂峰值约增 0.25°。退手仍快，保留导演原选项。
- 该方案逐帧检查四手与道具、六组手对手。道具、其他三只手保持原值，最后一次持有起重开网格最大差 0.000731 毫米。未检查帧间连续运动、衣袖或躯干。工作台的另存包在独立 Player 中重开，按全部角色关节及道具逆序复查。界面产物与这个重开包逐字节一致。早期 Python 实验包采用不同 ZIP 写法，工程内容和附件摘要相同。
- [走位预案](../grade/recheck/README.md)和[推箱](contact/README.md)仍有代理重叠。第 14 帧脚尖球进入箱体 20.65 毫米。另有[仅视觉腿部试算](../grade/recheck/fit/README.md)，可以让脚掌与箱体分离，但小腿仍有约 78 毫米相交，视觉脚跟和模拟脚跟分歧增大，没有将它并入默认工作台。
- 造境坡地保存为镜头工程。直接另存导演作品已用于两段交接、单人放杯和两位演员的推箱排练。新演员工程仍需要同版本骨架采集及接触校验。导入、求解和撤销不会覆盖源文件。

## 实测

独立工作台用 Ryzen 9 8945HX，Chromium 159，禁用 GPU，双栏各 576 × 412。每个镜头各试一次，从点击预览到确认可用计时，包含 Worker 与浏览器开销。倒拖每个作品帧，耗时覆盖更新双栏画布及时间线，不含物理重算。先缓存再播放，七镜头均观测到全部作品帧。实测记录在 `project/timing08/report.json`，为本机单轮测量。

| 镜头 | 作品帧数 | 预览等待，秒 | 缓存播放，帧/秒 | 倒拖 P50 / P95，毫秒 |
| --- | ---: | ---: | ---: | ---: |
| 罗盘持物 | 52 | 0.63 | 23.79 | 9.1 / 12.8 |
| 杯子双手 | 52 | 0.59 | 23.72 | 8.2 / 11.5 |
| 单人放杯 | 48 | 0.31 | 23.77 | 3.6 / 5.3 |
| 浅滩换位 | 124 | 2.38 | 23.87 | 16.9 / 23.6 |
| 调凳高 | 524 | 2.18 | 29.97 | 9.2 / 11.0 |
| 第一次推箱 | 72 | 0.74 | 23.85 | 2.4 / 3.4 |
| 换演员推箱 | 72 | 0.71 | 23.91 | 4.3 / 5.3 |

## 复现

在 `MapStudio/physics` 下运行，环境和原始采样步骤见[七镜头基线](REHEARSE.md)。以下目录相对本机运行根 `~/Documents/ZaojingReview/CinePhysics-1213/core/`。本机实录与工程不进入 Git。

1. 在工作台基线 H 上试新方案。运行 `node core/project/recovery.mjs H 接方候选目录 early1` 生成待复核的 readback.directorpack。接方候选在 `project/early/latecopy-c_2yyw8b`。
2. 调用 `python -B core/project/contact/sample.py readback.directorpack`。再次运行 recovery 命令，在末尾依次追加采样目录、逐帧播放器输出和四手几何审计目录。对应 `project/contact/sample-9ljbja6m`、`project/early/latecheck-9jgnkcop` 和 `project/early/lateaudit-ru_dvink`。核对实采骨点、工程、附件以及撤销后生成 `project/recovery-rQKbrz`。
3. 用新目录替换基线 H，按原有顺序构建 `studio/director08.html`，分别执行三组工作台检查。报告在 `project/review08`、`project/native08` 和 `project/contact/review08`。用 `node core/project/timing.mjs 页面.html 新输出目录` 测预览、播放与倒拖。
4. [build.mjs](kit/build.mjs) 是这次本机验收的组包脚本，输入目录代号按本轮证据固定。复拍后按实际输出替换路径。执行 `node core/project/kit/build.mjs 运行根` 和 `node core/project/kit/check.mjs 新包目录`。在 `project/kit-IGLW1w/test-MMsIHh/report.json` 记录异地解压结果。17 段 24 fps 视频完整播放，共 1,172 帧，浏览器丢帧 0。9 份导演作品均能在解压的工作台打开，检查无网络请求和脚本异常。
