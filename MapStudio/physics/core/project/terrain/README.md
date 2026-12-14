# 把造境试拍带进导演片场

这条路线把独立 SDK 计算出的动作和场景表面带入导演时间线。在工作台确认试拍后才生成独立副本。导演作品里可以单选演员、箱子、挡板、地面与表面网格。原工程另存，保留工作台输入以便重新求解。当前演示用自动化操作验证确认、撤销和重开，尚未经导演本人选片。

## 打开本机对照

本机证据根为用户文档下的 `ZaojingReview/CinePhysics-1213/core/project/terrain/`。打开 `review-NflBcs/review/index.html`，或解压同目录的 `review.zip`。每组左边是原版，右边是确认后的试拍。上排固定全身，下排反面俯看，可以原速、半速、循环、逐帧、跳关键帧，下载两版的 `.directorpack` 和 `.take.json`。剧组排练时以导演作品包为准，重新调节物理参数时使用造境试拍。不要把 build 目录的中间文件当作导演作品，只有 play 目录中重开的包才含布和水的逐帧缓存。

| 组 | 动作 | 准备目录 | 重开目录 | 摄影对照 |
|---|---|---|---|---|
| 0 至 2 | 改走位、把箱子移到干地、移回水边 | build-xNagIP | play-sptcxsj8 | movie-cvyu3stb |
| 3 | 固定鞋型，切换腿脚碰撞设置与步进频率 | build-7pGt8I | play-u2g93r3n | movie-afambm4c |
| 4 | 穿箱原片与横移 80 毫米的避让试拍 | build-bWb0b3 | play-2552dxtt | movie-lywdw_m1 |

每份 124 帧，24 帧每秒。10 份作品在独立的 CPU Unity 播放器实际导入、撤销、重做、打包、重开，各自正向和倒序取样。回拖顶点偏差均为零。修改路径的第一个位置键后，七块表面全部报缓存失效，撤销后恢复。第一至三组的六份输入只覆盖两种演员轨迹。同一演员的重复表演不算新增步态样本。

- [蒙皮](https://github.khronos.org/glTF-Tutorials/gltfTutorial/gltfTutorial_020_Skins.html)和[动画通道](https://github.khronos.org/glTF-Tutorials/gltfTutorial/gltfTutorial_007_Animations.html)用 glTF 2.0。独立重建绑定矩阵与父子变换，对照播放器的 [BakeMesh](https://docs.unity3d.com/6000.0/Documentation/ScriptReference/SkinnedMeshRenderer.BakeMesh.html)。关节误差小于 0.002 毫米，蒙皮小于 0.003 毫米，挂布小于 0.010 毫米，水面小于 0.021 毫米。这里测量的是转入误差，碰撞本身另测。
- [鞋底逐面检查](../solecheck/README.md)发现首版 F18 穿地 8.823 毫米。两球相切后，F73 横跨折面的三角形仍穿入 2.915 毫米。按脚长和两端半径补足弓后，六个输入共 1488 个单脚帧中最深 0.477 毫米，承重同点水平漂移小于 0.002 毫米。没有移动原骨点。以上只覆盖当前排练鞋和坡面。
- 第 3 组补做同鞋对照。演员和地面逐点相同，脚与箱子至少相隔 697.67 毫米。求解从 144 到 192 Hz，箱体位置变化不能归因为脚推。见 `../solecheck/same-shoe-u2g93r3n/`。
- 第 4 组的[真实三角面检查](../boxcheck/README.md)确认 F69 至 F84 有演员穿箱。横移后只剩 F69 右膝附近穿入 2.392 毫米，该帧仅测顶点会误判为分离。箱心水平净位移由 607.392 降至 35.825 毫米。两版鞋子都没有碰箱子。避让版没有保留原片的推箱力度。
- `review-NflBcs/playback-YBiWbF/report.json` 记录解压清单、试拍工程和按钮核对。无网络、关闭 GPU 的浏览器按原速播完 5 片，共 620 帧，620 次不同帧回调，零掉帧。视频由实际播放器重开的世界顶点经软件深度缓冲绘制。没有采集 GPU 最终颜色、阴影或像素历史，不据此判断原生着色、混合和渲染性能。

## 最小接口

从本目录导入。在宿主内先生成内存对照，保持原始数据不变。

~~~js
import {exportScene} from './scene.mjs'
import {forViewport} from '../../studio/bake.mjs'
import {createTake} from '../../../index.mjs'

const candidate = await exportScene(take, {actor, props, labels}, t => createTake(forViewport(t)))
// 查看 candidate.plan。用户确认输入和试拍后，向独立宿主传 archive、plan 与 panels。
~~~

传入一个演员编号、独立道具编号列表、可选的显示名和颜色。用 SDK 右手系世界米，Y 向上，时间从 F0 起。输入帧率取整数，当前限制 2 至 360 帧。输出的 archive 是内存中的导入包。演员骨架用 19 个关节，骨盆 XZ 交给原生走位轨，Y 保存在动画中。模型顶点保持右手系，宿主导入时镜像 X，原生轨道和相机另做一次对应转换。按完整帧取样，未保证帧间插值与 SDK 子步一致。

挂布保留拓扑，水面从高度场分块。每块至多 1200 粒子、3000 三角面、30 万粒子帧。按 `plan.panels` 顺序拼接每块 `frames`，每帧按 XYZ 小端 float32。私有宿主按首帧实际世界坐标核对焊接粒子与源点，拒绝歧义或错配。用宿主本身的输入签名及 16 位局部坐标缓存。水面借用原生布面顶点缓存播放，不具备原生流体求解功能。改走位、改箱子、改风或换布需在 SDK 重算。仅验证了改演员路径会触发所有缓存失效，宿主不会自动跟踪 SDK 的全部依赖。

## 复现

在 `MapStudio/physics` 执行。公开测试只需 Node 和现有依赖。实际试拍还需本机取证目录、原工作台记录、已有隔离播放器源码与其对应 Unity 编译工具。具体路径见 `native.py`。Python 依赖 NumPy、SciPy 与 Pillow，录制使用 FFmpeg、FFprobe 和 Windows 中文字体。每次产生新目录，所有运行输出留在本机。

~~~powershell
$root = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'ZaojingReview/CinePhysics-1213/core'
$t = "$root/project/terrain"
$env:TEMP = $env:TMP = $env:MAP_DIST = "$root/tmp"
$env:PUSH_CAPTURE_HOME = $root
node --test core/project/terrain/terrain.test.mjs core/grade/pushcapture/pushcapture.test.mjs
node core/project/terrain/prepare.mjs $root 0-before 0-after 1-before 1-after 2-before 2-after
node core/project/terrain/prepare.mjs $root 3-before 3-after
node core/project/terrain/prepare.mjs $root --guard
python -B core/project/terrain/native.py clone
# 依次代入上一步的 build 和本次新建的 host 目录名，串行运行。
python -B core/project/terrain/native.py $buildName $hostName
python -B core/project/terrain/verify.py "$t/$playName"
python -B core/project/terrain/movie.py "$t/$playName" 0,1,2
# 其余两次分别传 3 和 4。以下使用已保存的实测目录。
node core/project/terrain/review.mjs $root play-sptcxsj8/movie-cvyu3stb play-u2g93r3n/movie-afambm4c play-2552dxtt/movie-lywdw_m1
node core/project/terrain/replay.mjs "$t/review-NflBcs"
~~~

独立编译只增补私有播放器的回采类。当前输入是造境山道工程的两块实测地面、五件试摆道具、挂布、水面与动捕排练骨架，未携带整幅地图和正式角色皮肤。通用导出器支持已绑定三角网格或单个箱形道具，尚未处理多演员、材质贴图和任意复合碰撞体。未改共享编辑入口或用户源工程。
