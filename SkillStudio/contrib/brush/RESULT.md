# 笔刷研发线交付

## 画面圈选与局部重画复核（2026-12-13）

在 SkillStudio 根目录执行下列命令。第一个命令启动独立服务，其余命令在第二个终端执行。打开[画面改形](http://127.0.0.1:49164/draw) 可以手动复现，复拍脚本通过真实文件选择器、鼠标和画面时间轴走相同入口。

```powershell
node contrib/brush/serve.mjs
node --import tsx --test contrib/brush/brush.test.ts contrib/brush/contours.test.ts
node contrib/brush/redraw-review.mjs
```

| 复核 | 同机位实测 |
| --- | --- |
| A · 画范围 | 空作品的第 17 帧填入原话，在地面画闭合笔迹并采用。第 43 帧两位目标演员的模型根均抬升 0.37 m，施法者保持原位。 |
| A · 收小并缩短等待 | 在预览里点选范围并重画小圈，第 43 帧仅圈内演员抬升 0.37 m，圈外演员为 0 m。「蓄力太久了」把 wait 从 1.20 s 改到 0.78 s。逐字段比较显示其他数据相同。提前后的第 30 帧已有抬升，原先该帧三个演员均为 0 m。 |
| B · 圈剑尖并接线 | 手绘剑形并填入「我想这么转」，先将角速度调到 3.4 rad/s、半径调到 1.2 m。在第 13 帧圈中正在转动的剑，从剑刃一侧接到另一侧。局部 X 方向的剑尖由 1.63 m 延至 2.23 m。柄部原顶点、角速度、独立半径、ID 和此前的地面对象均保留。 |
| B · 取消、只画图、重开 | 加文字重画后取消，下载的数据和同帧画布像素恢复原样。仅用同一条笔迹重画，得到与有文字时相同的画布像素。采用并保存、重新打开后，在第 13 帧选中该对象，画布逐像素一致。反面可再次圈中。 |
| 开放线和草图 | 从空作品拖一条直线，在画面中点选，在线段中间落笔重画，取消恢复空作品。文件选择器导入一张浅底闭合手绘剑图，生成独立立体对象，取消后其余对象逐字段相同。 |

独立测试 9 项通过，TypeScript strict 检查通过，浏览器 pageerror 为 0。封闭地面范围的显示、包含判断和抬升共用同一组轮廓点。边界按脚下锚点计算，边上的点计入范围。旋转道具按独立半径判定覆盖，1.39、1.40、1.41、2.20 m 四个边界样本在加长轮廓前后结果一致。

录制在 C:/Users/26349/Documents/SkillStudioDev/contrib/brush/redraw。A-final.mp4 和 B-final.mp4 分别为 54 和 72 帧、30 fps，配套有每帧缓存和同机位修改前后图。compare.jpg 上一行为 A 第 43 帧缩圈前后，下一行为 B 第 13 帧改剑尖前后。仓库内保留两份实际下载的可编辑样例。

新增文件为 contours.ts、contours.test.ts、draw.ts、draw.html、sketch.ts、redraw-review.mjs、A3-short.contours.json、B2-long-tip.contours.json。index.ts 导出 previewContour、proposeContour、redrawEdge、liftAt、affectedByContour 和 contourDocument。复用现有 three、zod、esbuild、tsx、playwright-core 及预览角色，未新增 npm 依赖。测试草图为脚本生成的原创描边。

本次结果来自独立预览。地面对象以脚下锚点决定受影响演员，抬升直接应用到显示模型。道具绕演员锚点旋转，试演角色使用现有骨骼片段。完整工作台的击飞状态、持剑动作与挂手、跨蓝图节点的笔迹和文本理解，以及 .skillproject 中的轮廓持久化，均需主会话接线后再次验收。当前独立入口用 .contours.json 保存轮廓作品；旧版节拍粒子配方仍从原画板打开。

入口为 index.ts。compileBrush(input) 校验笔迹、生成管体路径和每拍发射量。createBrushView(scene) 提供 sample(recipe,time,anchors) 和 dispose()。配方中的二维点可再次编辑。运行时使用绝对秒与固定随机种子，无帧间追赶或工程回写。

## 文件和复现

| 文件 | 用途 |
| --- | --- |
| index.ts | 可单独导入的效果模块，只依赖 three 和 zod |
| preview.ts、preview.html、serve.mjs | 画板、配方编辑、采用与放弃、保存与重开、只在本机运行的预览 |
| stage.ts | 可选双人试演，读取 SkillStudio 已有角色资源，用 Session 导出标准工程 |
| samples.json | 折线与卷曲线两种初始轮廓 |
| edit-0、edit-1 的 .brush.json 和 .skillproject | 实际操作后保存的笔刷与对应演员工程 |
| brush.test.ts、review.mjs | 确定性测试、实际浏览器操作、截图与原速视频编码 |
| README.md、RESULT.md | 使用说明、研究与验证记录 |

从 SkillStudio 根目录运行，依赖沿用已安装的 Node、tsx、esbuild、Three.js、Zod 和 playwright-core。浏览器复拍使用 Chrome 软件 WebGL 和本机 FFmpeg。先在一个终端启动服务，再在另一个终端运行复拍。

```powershell
node contrib/brush/serve.mjs
node --import tsx --test contrib/brush/brush.test.ts
node contrib/brush/review.mjs
node contrib/brush/review.mjs --cast
```

基于 Quaternius CC0 角色及动画的双人试演只读取本工程已打包的 astral.glb、ember.glb，显示时归一到工程身高、调整朝向与站位。来源和授权见 public/actors/heroes-sources.json。新造型和两份轮廓由本模块生成，无外部图片。

## 实测

从画板拖出折锋，改三拍时刻并采用；另一例选卷流、改节奏、采用。分别下载、重开笔刷并生成 640 × 360、30 fps 的逐帧缓存。每例包含正面、反面、侧面、换位正面，并在双人试演补拍同机位关闭特效的完整段。折锋 54 帧，卷流 62 帧。两份试演工程已通过当前 projectSchema.parse。

| 固定种子测试 | 低 | 中 | 高 |
| --- | ---: | ---: | ---: |
| 折锋峰值粒子 | 20 | 53 | 84 |
| 卷流峰值粒子 | 16 | 40 | 64 |
| 主体轴向段数 | 32 | 64 | 96 |
| 每拍发射比例 | 25% | 60% | 100% |

六项独立测试通过。每档每例先顺序采样 127 帧，再十次按不同偏移的置换次序遍历全部帧，比较当前可见矩阵、实例颜色及主体颜色、可见性。检查过期、负时间、dispose 后场景清空。完整 TypeScript 入口通过 strict 类型检查。

独立场景通过 renderer.info.render.calls 扣除网格的单次绘制，测得效果最多 2 次。低档管体截面从 8 边降至 4 边。建议集显先试 medium，达到宿主帧预算后再决定是否用 high。软件 WebGL 复拍测量绘制与像素，物理集显实时帧率尚待上机测量。

亮度逐像素、逐帧测量。以 sRGB 输出码值按 Rec.709 权重加权，折锋最大 0.694，卷流最大 0.738。两例三机位及换位的近白像素累计为 0，判据为 R、G、B 均至少 250。该指标描述本次画面，不代表 HDR 物理亮度。

第 4 帧观察到折锋管体和粒子在正面同色区域内难以分层。保留相机、节奏和轮廓，给管面增加按局部法线计算的色阶后重新采样整段。侧面仍可看见深度起伏，正面可以辨认管面明暗。修改前完整段为 before.mp4。当前审看采用输出帧和整段接触表，视频按作品帧率编码。

## 接线

主会话在效果节点采用后缓存 compileBrush 的返回值，在当前技能实体的作品时刻，用稳定节点 ID 取视图并传发射挂点。选中节点修改时保留 BrushInput 作为候选，采用后再持久化。当前严格 Project 不含任意笔迹字段，所以交付采用同名配方侧文件。标准工程保留技能 ID、主色、演员、图位置；完整笔刷在独立预览打开 .brush.json。主会话可在技能 schema 加可选笔刷配方，迁移旧工程时保持缺省，再通过 Session.propose 提交。蓝图边、自然语言解释及主工作台发布由主会话接线。

输出位于 C:/Users/26349/Documents/SkillStudioDev/contrib/brush。纯效果和 cast 子目录分别保存 metrics.json、原始 PNG 帧及 MP4。视频名第一位为样例序号，第二位 0–4 分别指正面、反面、侧面、换位、隐藏效果。双人片用于观察效果与角色的尺度和时间关系，示例挂点取场景坐标。粒子残留随当前挂点一起移动，若需离手后保留历史世界位置，宿主还需提供出生时刻挂点轨迹。
