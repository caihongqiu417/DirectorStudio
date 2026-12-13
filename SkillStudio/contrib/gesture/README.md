# 画面编辑

在 SkillStudio 根目录运行 `node contrib/gesture/serve.mjs`，打开 [独立演示](http://127.0.0.1:49162/)。右侧选择「落点」「范围」或「弯轨迹」，点击地面或按住拖动。两侧同步显示同一作品帧，点「采用」保存本次候选。范围是影响半径，落点模式会把此招的目标改为地面。弯轨迹调整水平侧偏并切换为弧线，保留原有高度。点选模式支持从重叠对象列表选一个。

`example.skillproject` 是浏览器实际编辑并保存的工程，可在独立页或工作台打开。演示以第一招为活动技能，使用原创 Canvas 程序绘制人物和轨迹标记，无新增外部图像或角色资产。

## 接口

从 `index.ts` 导入 `mountGesture(container,host)`。container 是相对定位、无边框的视口。卸载时调用返回的函数。host.project 读取 Session.accepted，activeId 读取所选技能 ID。projectPoint 与 unprojectGround 使用相对视口左上角的 CSS 像素，投影失败返回 null。世界点以米为单位，Y 向上。相机和拾取半径只留在宿主及交互层。

host.frame 提供当前作品帧。requestPreview(next,base,frame) 用 Session.propose(next) 替换候选，并按同一镜头与 frame/fps 采样两版。cancel 调 Session.cancel，onCommit 调 Session.accept。工作台应在切换工程、技能或其他候选来源前卸载当前组件。组件独占这次候选。拖动期间应保持编辑镜头固定。

geometry() 返回起手挂点 origin、当前求值目标 goal、实际影响中心 center。追踪、选敌或近身技能请由宿主提供这三点。hits() 提供当帧角色、目标和飞行物的世界锚点与标签。onSelect(hit) 接入已有点选逻辑。未提供 hits 时使用演员脚下的锚点。独立页演示单发地面技能，点击命中依据锚点附近 22 CSS 像素。宿主应在编辑模式停用已有视口的左键拖动处理，右键和滚轮仍交给镜头。

## 参考实现

阅读 Three.js DragControls 的视口归一化和射线交平面处理。演示直接调用已有 three 依赖的 PerspectiveCamera 和 Raycaster，组件通过宿主回调使用同一坐标约定。[DragControls 源码](https://raw.githubusercontent.com/mrdoob/three.js/dev/examples/jsm/controls/DragControls.js)

根据 W3C Pointer Events 的 capture、cancel、primary pointer 与 touch-action 规则实现鼠标和单指共用的拖动生命周期。[Pointer Events](https://www.w3.org/TR/pointerevents3/)

## 复测

在 SkillStudio 根目录运行以下命令。浏览器复测前保持独立演示服务运行。本机需要 Chrome、ffmpeg 及工程已有 Node 依赖。

```powershell
node --import tsx --test contrib/gesture/coordinate.test.ts
node --import tsx contrib/gesture/review.mjs
```

输出在当前 Windows 用户的 Documents/SkillStudioDev/contrib/gesture。每个作品帧从浏览器画布直接取样，ffmpeg 按工程帧率编码。

## 在当前帧画、圈选和再改

打开 [独立笔迹工作台](http://127.0.0.1:49162/ink.html)。右侧是当前可编辑候选，左侧是最近采用的工程，两边共用机位与作品帧。拖动绘制或勾选「逐点点击绘制」，每次点击给一个顶点，再点「完成点绘」。

1. 空工程里选「画地面范围」，写「蓄力的时候就亮这块，蓄完让里面的人飞一点」，围住目标 2、3。拖作品帧到 44 看两人离地，采用。用「点选或圈选对象」圈住刚画的范围，再在目标 2 脚下重画小圈。采用后输入「蓄力太久了」，点「只预览文字」。第 24 至 39 帧可看见目标 2 离地。
2. 选「画地面范围」，输入「我想这么转」，在施法者脚下绕一圈。也可以输入相同原话后选 sword-sketch.png，草图边界变成可编辑剑形。调整转速、半径后点「预览参数」。停在第 12 帧，用「点选或圈选对象」圈住剑，写「这把再大点」并画一个更长的轮廓。选「画线替换一段边缘」可以只改剑尖。取消回到上次采用的作品。采用后保存，或从「重开作品」载入 handdrawn.gesture.json。
3. 不填文字，选「画开放线条」画一笔。圈住它再重画，或在列表中选择节点。多个对象重叠时列表保留各自 ID。

从 index.ts 导入 mountInk(canvas,fileInput,wordsButton,host,clickControls?)，卸载时调用返回函数。canvas 是视口的透明笔迹层。host.context 提供当前候选 Project、revision、活动节点 ID、作品帧、画笔类型和原话。host.projection 冻结落笔时的绘制平面，返回相对视口 CSS 坐标到米的转换函数。地面线和范围保存世界 XZ，道具保存相对本帧旋转姿态的局部 XZ。host.select 接收屏幕圈选；正式视口在此处查询可见网格及节点 ID。host.preview 接收文字、草图或笔迹及其上下文，在同一候选上继续编辑。图像提取期间切换作品、节点或作品帧会使结果失效。

独立页复用 contrib/brush 的 readSketch、previewContour、containsPoint 和 redrawEdge。readSketch 支持浅底单个连通的深色轮廓。旋转圈表示绕施法者转并设置半径，剑的外形可由实际草图或轮廓供给。自由曲线与圈仅按选中的画笔及可解析文字编辑。现有玩家工作台的图像参考和拖弧线分别执行原有功能。

笔迹复测命令在 SkillStudio 根目录执行。浏览器复测依赖运行中的独立服务。workbench-probe 读取单独运行的本机完整工作台。

```powershell
node contrib/gesture/serve.mjs
# 另一终端
node --import tsx contrib/gesture/ink-review.mjs
node contrib/gesture/workbench-probe.mjs http://127.0.0.1:48937/
```
