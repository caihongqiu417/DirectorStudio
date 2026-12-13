# 在画面上圈、画、再改的玩家入口复核

2026 年 12 月 13 日，从三个本机页面的空白会话开始。鼠标实际落笔，草图通过文件选择器导入，改动通过页面按钮预览、采用、取消、下载和重开。主工作台用现有离线文字识别，浏览器用 CPU 软件 WebGL。以下结果对应本次实际加载的页面，三个脚本的 SHA-256 和观测值可直接核对。[记录](<C:/Users/26349/Documents/SkillStudioDev/contrib/catalog/drawing-review/2026-12-12T17-54-32-779Z/observed.json>)

## 玩家现在从哪里做

| 页面 | 这次实际完成的操作 | 观察到的缺口 |
|---|---|---|
| [完整工作台 · 技能蓝图](http://127.0.0.1:48937/?graph) | 空项目中在地面画圈，松手后工程内容相同，技能数仍为 0。再输入 A 的原话得到「聚气直线灵珠」。在角色旁另画一圈并输入「我想这么转」，界面提示无法识别，技能数为 0。「AI 与精修」可添加草图参考，打开细节能取主色、边缘色和指定数量。 | 这版蓝图未把画过的地面或参考图里的剑变成可选、可重画的节点。A 的笔迹范围和击飞、B 的圈剑追改均未在完整工作台跑通。[A 的蓝图结果](<C:/Users/26349/Documents/SkillStudioDev/contrib/catalog/drawing-review/2026-12-12T17-54-32-779Z/main-a-preview.png>) · [B 的提示](<C:/Users/26349/Documents/SkillStudioDev/contrib/catalog/drawing-review/2026-12-12T17-54-32-779Z/main-b-preview.png>) · [草图参考入口](<C:/Users/26349/Documents/SkillStudioDev/contrib/catalog/drawing-review/2026-12-12T17-54-32-779Z/main-sketch-input.png>) |
| [独立三维画布 · 在画面上改形](http://127.0.0.1:49164/draw) | 在同一作品先画范围、圈选后重画，再导入剑轮廓、选中旋转时的剑并画长。当前对象、作品帧、候选按钮及圈内演员名单均可见。 | 保存格式是该页的 `.contours.json`。单独输入「想要速度更快」没有识别到已选的剑，本次用页上的转速输入框完成这一轮。验证对象是旋转道具轮廓，整身持剑动作同步及转圈阶段之外的剑尺寸尚未验收。 |
| [独立双栏画布 · 在预览上画下一笔](http://127.0.0.1:49162/ink.html) | 选「画开放线条」，用「逐点点击绘制」落四点并完成。采用后圈住旧线，直接重画，在同机位同时看到左边旧线和右边新线。全程文字为空。 | 本次核对了这条开放线的手绘入口、选区和反馈。作品保存与 A、B 的数字对照取自上面的三维画布。[左右对照画面](<C:/Users/26349/Documents/SkillStudioDev/contrib/catalog/drawing-review/2026-12-12T17-54-32-779Z/gesture-open-line-redraw.png>) |

## A　蓄力时亮这一块

1. 在三维画布正面第 10 帧选「新画地面范围」，写「蓄力的时候就亮这块，蓄完让里面的人飞一点」，围着演员 2 和 3 的脚下画圈。初次预览已显示地面轮廓，采用后第 42 帧两名演员的根节点都比初始站位高 0.35 米。[蓄力画面](<C:/Users/26349/Documents/SkillStudioDev/contrib/catalog/drawing-review/2026-12-12T17-54-32-779Z/a-wide-charge-f10.png>) · [击飞画面](<C:/Users/26349/Documents/SkillStudioDev/contrib/catalog/drawing-review/2026-12-12T17-54-32-779Z/a-wide-lift-f42.png>)
2. 回第 10 帧，用「点选或圈选」圈住同一块地面的可见部分，选「重画选中对象的轮廓」，只围住演员 2。这一笔没有输入文字。第 42 帧演员 2 上升 0.35 米，演员 3 为 0 米。两版地面对象 ID 相同，重画只替换了轮廓。[缩圈后第 10 帧](<C:/Users/26349/Documents/SkillStudioDev/contrib/catalog/drawing-review/2026-12-12T17-54-32-779Z/a-small-charge-f10.png>) · [缩圈后第 42 帧](<C:/Users/26349/Documents/SkillStudioDev/contrib/catalog/drawing-review/2026-12-12T17-54-32-779Z/a-small-lift-f42.png>)
3. 选着小圈说「蓄力太久了」，点击「预览这句话」。保存前后逐字段比较，等待由 1.20 秒变为 0.78 秒，只有等待字段不同。新时序第 29 帧仅演员 2 离地，升高 0.34 米。[可重开的作品](<C:/Users/26349/Documents/SkillStudioDev/contrib/catalog/drawing-review/2026-12-12T17-54-32-779Z/a-shorter-wait.contours.json>)

## B　转起来的时候把这把剑画长

1. 在同一作品写「我想这么转」，通过「用草图生成旋转道具」选入本次原创的单件剑轮廓。道具自动选中。说「想要速度更快」得到无法映射的提示，改用「旋转速度」把 2.4 调到 3.6 弧度/秒，再采用。[输入草图](<C:/Users/26349/Documents/SkillStudioDev/contrib/catalog/drawing-review/2026-12-12T17-54-32-779Z/original-sword.png>) · [重画前第 8 帧](<C:/Users/26349/Documents/SkillStudioDev/contrib/catalog/drawing-review/2026-12-12T17-54-32-779Z/b-speed-f08.png>)
2. 正面第 8 帧圈住剑中段，选「重画选中对象的轮廓」，输入「这把再大点」，沿可见剑身画出更远的剑尖。剑尖沿道具局部 X 轴的位置由 1.896 米变为 2.496 米。只改了该剑的轮廓，转速仍为 3.6 弧度/秒，独立作用半径仍为 1.4 米，前一步的地面范围整项相同。[重画候选](<C:/Users/26349/Documents/SkillStudioDev/contrib/catalog/drawing-review/2026-12-12T17-54-32-779Z/b-long-preview-f08.png>)
3. 点「取消」并保存，得到上一版剑和范围。重画后采用、保存，刷新页面并重开，两层对象含稳定 ID 在内逐字段相等。正面第 8 帧可再选中加长的剑。[重开画面](<C:/Users/26349/Documents/SkillStudioDev/contrib/catalog/drawing-review/2026-12-12T17-54-32-779Z/b-reopened-f08.png>) · [含范围和剑的可编辑作品](<C:/Users/26349/Documents/SkillStudioDev/contrib/catalog/drawing-review/2026-12-12T17-54-32-779Z/b-long.contours.json>)

## 给主入口的反馈文案

下列为结合本次操作拟定的接线文案。

| 玩家看到的时机 | 建议显示 | 绑定的实际状态 |
|---|---|---|
| 空白时准备落笔 | 「在地上圈出你想让它亮起来的地方。」 | 当前画笔是地面范围，松手即生成可取消候选。 |
| 预览范围画小之后 | 「这个圈里现在只有 2 号。播放看看谁会被打起来。」 | 显示新轮廓实际包含的演员，播放后再显示真实离地结果。 |
| 圈住正在转的剑 | 「选中了这把剑。沿剑身画出你想要的长度。」 | 当前帧与对象 ID 保留。双栏页圈选后已能直接重画，三维页圈选后默认进入局部改边，重画整把剑还要切一次工具。 |
| 刚画长，尚未采用 | 「剑变长了，还是按刚才的速度转。采用这版吗？」 | 只有比较确认转速相同时才显示这句话，并提供采用和取消按钮。 |

主会话接入时要把笔迹、当前作品、选中节点与作品帧一起传给候选编辑。范围反馈读同一多边形的运行结果。剑轮廓绑定当前帧的道具局部平面，预览基于上一轮编辑。公共工作台还需要提供轮廓数据的保存重开入口，按上述 A、B 顺序从空工程再验收。

## 复现

完整工作台及两个独立页运行时，从 SkillStudio 根目录执行。程序采用已有 Playwright 和 Three.js，在 C 盘按次写入观测、截图、原始草图和可编辑文件。本次草图由复核脚本原创绘制，演员与场景来自各入口现有资源。[复核脚本](./drawing-review.mjs) · [演员资源说明](../../public/actors/README.md)

```powershell
node contrib/catalog/drawing-review.mjs
```

独立服务的入口命令分别为 `node contrib/brush/serve.mjs` 与 `node contrib/gesture/serve.mjs`。工作台沿用已经运行的本机服务。复核程序的退出码表示操作、测量和文件断言已执行，主工作台的缺口作为观测写进报告。
