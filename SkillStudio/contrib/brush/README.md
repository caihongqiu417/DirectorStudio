# 星织笔刷

## 在三维画面上直接画和改

启动下方服务后打开[画面改形](http://127.0.0.1:49164/draw)。从空作品起步，选择「新画地面范围」「新画旋转道具轮廓」或「画一条立体线」。用一句话配合笔迹时，先填文字再落笔。只画图也会生成预览。草图文件支持浅色底上单个连通剪影或闭合描边，导入时提取外边界并生成有厚度的几何。

1. 预览后选「点选或圈选」，在当前作品帧圈住要改的对象。选中后从旧边缘一处起笔，经过新位置，接回旧边缘另一处。开放线替换两端之间的一段，闭合轮廓替换两端之间较短的一侧。需要整圈重画时选「重画选中对象的轮廓」。
2. 「预览这句话」在当前候选上继续修改。「取消」回到最近一次采用的作品。「保存作品」输出已采用的轮廓、稳定对象 ID 和参数。重新打开后可在画面中点选，也可用当前对象列表切换。
3. 用两份实际编辑的作品复现。打开 [A3-short.contours.json](A3-short.contours.json)，到第 30 帧看缩圈后的受影响演员。打开 [B2-long-tip.contours.json](B2-long-tip.contours.json)，到第 13 帧圈住剑尖继续重画。旋转速度和地面作用半径可以独立设置。

### 宿主接口

`previewContour(current, { selectedId, frame, fps, text, edit })` 从当前可见的轮廓文档生成候选，返回 document、稳定 id、作品帧和秒数。edit 支持 create、reshape、edge、parameters，只有文字时省略 edit。画场地时传入世界 XZ 米坐标，画道具和立体线时传入该作品帧挂点坐标系的局部 XZ 米坐标。draw.ts 演示命中可见网格、冻结帧、射线求交和逆变换。主会话应将对象 ID 关联到蓝图节点或节点内的稳定子对象，把候选交给工程会话确认。老工程的 createRuntime、sample 和粒子入口继续使用原协议。

文字演示支持上述两个例子的等待、轻微抬升、显示范围、旋转、快慢和尺寸调整。笔迹指定了新尺寸时，只采用画出的几何尺寸。自由文本规划和动态演员骨骼挂点由宿主接入。画面复核命令及指标见 [RESULT.md](RESULT.md)。

在 SkillStudio 根目录运行以下命令，再打开 [笔迹工坊](http://127.0.0.1:49164)。服务只监听本机。构建在内存中完成。

```powershell
node contrib/brush/serve.mjs
```

在画板上拖出一笔，选主色，在节拍栏输入逗号分隔的秒数，点「预览修改」。拖作品帧或切换相机查看。点「采用」后保存为可重新打开的 .brush.json。也可以在「几何与粒子参数」直接编辑 outline 坐标。打开文件后可预览、采用或放弃。

```ts
import { compileBrush, createBrushView } from './contrib/brush/index'
const recipe = compileBrush({
  outline: [[-1, 0], [0, 1], [1, -.3]],
  color: '#67dec7',
  rhythm: [0, .38, .82]
})
const view = createBrushView(scene)
view.sample(recipe, frame / fps, { origin: { x: 0, y: 1.2, z: 0 }, yaw: 0 })
view.dispose()
```

轮廓用连续二维采样点表达，横向向右，纵向向上。编译会居中、等比缩放并按弧长重采样。曲线沿 Z 起伏，生成有横截面的管体；实例化八面体沿轮廓出生并散开。右手系，Y 向上。父节点坐标系内的 origin 单位为米，yaw 单位为弧度。每次采样传入同一作品时刻的挂点。主体和残粒均跟随当前挂点。

| 编辑项 | 含义 |
| --- | --- |
| size / thickness / depth | 轮廓最长边、管体半径、深度波幅，单位米 |
| rhythm / life / residue | 每批出生时刻、基础寿命、额外消散时长，单位秒 |
| count / seed | 每拍高档发射量与固定随机种子 |
| noise | 起伏位移系数，单位米 |
| quality | low、medium、high |

重新编译编辑后的输入并重用 view。持久化输入；编译产物含 Three.js 曲线。sample 返回当前 particles 和预期 drawCalls。dispose 释放本视图的几何、材质与实例缓冲。

## 参考与来源

Effekseer 将发射数、时刻和寿命独立设置，F-Curve 支持按相对寿命采样；Ribbon 用粒子的出生顺序连成带。笔刷采用节拍发射、年龄包络及独立残留时长。[基础设置](https://effekseer.github.io/Help_Tool/en/ToolReference/common.html) · [F-Curve 与 Ribbon 教程](https://effekseer.github.io/QuickTutorial_Tool/QuickTutorial_en.html)

Effekseer 的扰动力场暴露种子、尺度和强度。这里用固定种子选择每粒的相位，并按绝对年龄求有界位移。[Force Field](https://effekseer.github.io/Helps/15x/Tool/en/ToolReference/locationAbs.html)

阅读 Godot CPUParticles3D 的 set_emitting、set_amount 与 MultiMesh 实例缓冲配置，采用固定种子与实例批绘思路。运行时直接复用已安装的 Three.js 曲线、管体、八面体和实例网格，以及 Zod 校验。两份样例坐标和程序造型均为本项目原创，可随项目使用和修改。没有引入外部模型、纹理或第三方源码片段。[Godot 粒子实现及 MIT 许可](https://raw.githubusercontent.com/godotengine/godot/master/scene/3d/cpu_particles_3d.cpp)
