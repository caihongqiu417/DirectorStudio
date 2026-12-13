# 造境 · 让试色保留场景原有的光

[原速四格对照](file:///C:/Users/26349/Documents/ZaojingReview/PreviewSpeed-1213/appearance2/compare.mp4) · [逐帧切换输入与结果](file:///C:/Users/26349/Documents/ZaojingReview/PreviewSpeed-1213/appearance2/index.html) · [可继续编辑的拱廊](file:///C:/Users/26349/Documents/ZaojingReview/PreviewSpeed-1213/appearance2/live/reopened.zaojing) · [复跑脚本](replay-look.ps1)

**建议本机审美术时优先直接看完整渲染。** 拱廊和林道在这台电脑上本来就能完整渲染，林道的草、远处的雾都更齐全。新方案适合后续只能拿到简化画面、开头能给一张同机位完整渲染的视口。这是独立试验。主程序与发布的 v4 权重保持原样。

四格片左上是原材质稿配原 v4，右上是带工程光照的新输入，左下是新输入配新校色，右下是完整渲染。第 23 帧看柱边和拱下阴影，第 72 帧转到背面，第 87 帧看回转。视频逐格取自同轨迹另一次采集，每格 512 × 288。首帧只作校色，各取第 1 到 96 帧，以每秒 24 帧合成。测时期间不保存 PNG。下文的速度取自实跑日志。

## 这次改了哪里

1. **从渲染输入保留信息。** [原渲染分层](../../renderer/set.ts)里，材质稿会换掉天空和光源。原 [v4](../stream/temporal.py) 用 128 × 72 的邻域预测色差，原尺寸的轮廓两侧可能共用一片校正。镜头来回时，光流还会把旧的色差带回来。只换校色对不同场景有利有弊。
2. **把光交给工程。** [guide.js](guide.js) 单独画一遍工程材质、天空、日光、灯具和曝光。选择原光照参数后跳过标记为 detail 的细节物、雾与 Film 屏幕后期，再直接绘制。结束后恢复可见性、通道、时间、曝光、绘制目标、雾和背景。天空、阴影和明暗关系的改善来自这一步普通渲染。单独保留天空的对照见下表。
3. **让每个原尺寸像素自己参与校色。** [shot.py](shot.py) 将 v4 第一层的 12 个输入限制到局部匀色情形，三组 BGR 取同一像素，三项纹理差为零。归一化后得到 16 个固定的 ReLU 特征，另保留原颜色和常数项。只重估输出层，预测参考图与输入之间的差。原版时序门控和旧输出层在这个分支停用。固定一套映射后，相同输入颜色的结果只由当前像素决定。没有画面坐标、物体名或题材规则。
4. **让首帧自己选拟合强度。** 用一对严格对齐的画面，在上下左右各留出半幅做交叉验证。按最大特征值的相对尺度用 2 的幂扫描岭回归强度，范围由 float32 尾数位数决定。同时比较保持原色和整体平移。按留出区域均方误差选出一种，再用全部 147456 个像素重算参数。后续帧不参与拟合。未见过的颜色仍可能预测不准。
5. **只传一对图。** [shot.cpp](shot.cpp) 在 CPU 上按半行累计四个分区的二阶矩，共用这些统计量验证候选，省去多份全图中间数组。首帧传入两张无损 RGBA，合计 1179648 字节。响应头携带 124 个 float32 参数，原始长度 496 字节，Base64 编码，正文为空。之后由 [local.js](local.js) 在独立 WebGL2 画布读取当前帧，执行同一映射。每帧仍有视口到纹理的传输，后端不再收图。CPU 版本和原时序版本可分别选择。

## 最小接入

仅在独立、已暂停且准备好的造境预览视口使用。一次只给一个试色画布。输入与输出都为不透明的 512 × 288，时间单位为秒。试色画布不给拾取、碰撞、相机或对象编号提供数据。场景提议、放弃、确认、撤销仍走 SDK。

```js
import {localShotCamera} from '../neural/fast/local.js'

const camera = localShotCamera(pausedViewport, separateCanvas, '/preview')
await camera.begin(firstView, firstTimeSeconds, 'lit')
await camera.picture(nextView, nextTimeSeconds)
camera.reset() // 换镜头、改光、切换提案、放弃或撤销时先清除
// 新场景准备好后重新 await camera.begin(...)
camera.dispose() // 关闭试色
```

`begin` 在同一时间、同一机位画一次完整参考和一次输入。需要等它成功再送下一帧。已有对齐首帧对的外部视口也可以使用 [preview.mjs](preview.mjs) 的 `fastPreview(canvas,{codec:'rgba',mapOnly:true})`，调用 `request(input,'surface',revision,beauty,true)`。用 `shotDisplay(output).prepare(reply.shotMap)` 设置参数，在**同一个** display 实例上调用 `draw(input)`。需保留独立画布，失败时展示原图。上下文丢失后重建。外部宿主接线与不同设备尚未实测。

使用 [build.cmd](build.cmd) 重新生成包含 `keyMoments` 的 DLL，设 `MAP_DIST` 指向其目录。独立启动命令如下。复跑脚本已自行启动并关闭基准服务，两种方式分开用。

```powershell
& $env:ZAOJING_VIDEO_PYTHON -I -B -u service.py $env:ZAOJING_STREAM_WEIGHTS --shot
```

仅监听 `127.0.0.1:48237`，二进制 POST 到同源 `/preview`。测试页由 `--bench` 提供。宿主另一个端口接入时需同源转发，保留宿主的来源检查，向上游发送本机服务对应的 Host 与 Origin。延迟不含额外转发。无首帧、白模层和常规启动继续走原模型。原处理器兼容入口见 [README](README.md)。服务不带多路调度，忙时拒绝排队。

## 同机位画质

比较对象是造境自身的完整渲染，误差表示接近程度。每场景先横移 ±6 米，再按每帧 7.5° 环绕到反面并返回。固定视点目标，去掉第 0、24、48、96 帧的首帧机位，剩 93 帧。颜色用 8 位 RGB 平均绝对误差，越低越好。相似度用亮度 SSIM，越高越好。回看误差对 45 对重复机位算去程与回程的差，再扣除同一对完整渲染自身的变化，取绝对值的均值。

| 输入与方法 | 拱廊颜色 | 相似度 | 回看 | 林道颜色 | 相似度 | 回看 |
|---|---:|---:|---:|---:|---:|---:|
| 原材质稿 | 22.36 | .838 | 0 | 40.69 | .609 | 4.40 |
| 原材质稿 + 校准过的 v4 | 19.49 | .838 | 4.36 | 19.11 | .671 | 6.57 |
| 原材质稿 + 新校色 | 20.87 | .842 | 0 | 18.62 | .684 | 4.25 |
| 只恢复天空 + 新校色 | 13.09 | .892 | 0 | 21.10 | .672 | 4.31 |
| 工程光照输入 | 12.20 | .953 | 0 | 14.28 | .786 | 3.70 |
| 工程光照输入 + 校准过的 v4 | 8.40 | .948 | 2.96 | 12.51 | .777 | 5.51 |
| 工程光照输入 + 新校色 | **5.76** | **.957** | **0** | **9.00** | **.794** | **3.72** |

单换模型会使拱廊整幅误差上升。林道单换天空也有退步。新校色保留了原光照输入的大部分稳定性，林道的回看误差比光照输入本身稍高。它补不了草丛几何、雾、微小接触阴影和其他缺失结构。第 72 帧背面树叶间的亮度差仍然明显。

**固定旧输入再试。** 只读旧录制的拱廊、林道、穿门与室内素材，分别留出 14、14、46、18 帧，来自 `NeuralStream-1213/{arch,garden}-input`、`stream/turbo` 第 24 至 71 帧和 `DetailRestore-1213/shots/test`。下表按原 v4 → 新校色比较。边界来自原物体编号，重现区域由已有评测工具计算。四段都做镜像输入、镜像首帧并把结果翻回，最大差为 0。

| 素材 | 整幅 | 物体边界 | 遮挡后重现 | 回看 |
|---|---:|---:|---:|---:|
| 拱廊 | 17.44 → 17.79 | 20.21 → 19.78 | 15.83 → 13.77 | 7.09 → 0 |
| 林道 | 15.48 → 15.60 | 20.84 → 18.23 | 18.32 → 16.77 | 6.92 → 4.07 |
| 穿门 | 19.53 → 17.28 | 22.80 → 23.72 | 25.40 → 26.33 | 7.37 → 2.24 |
| 室内 | 23.58 → 17.42 | 25.50 → 21.11 | 24.08 → 20.42 | 4.29 → 0 |

穿门边界与再现有退步。换位样本改变 40316 个像素，在冻结校色参数的情况下，未变化区域没有像素误改。编辑后若主动重新拟合，其他地方的颜色也可能改变。

## 运行耗时

AMD Ryzen 9 8945HX、RTX 5070 Ti Laptop GPU、Chrome 159、ANGLE D3D11，CPU 使用 AVX2 和 FMA，禁用 CUDA。每格为毫秒 **P50 / P95 / P99**，按最近秩取值。每个场景 96 个热帧。完整渲染按浏览器动画回调采样。两种试色按实际 24 帧/秒的时钟送入。完整渲染和本机试色从绘制前量到读回输出画布一个像素，包含等待 GPU 完成，不含显示器扫描。分项另跑，不能加和得到全程。

| 项目 | 拱廊 | 林道 |
|---|---:|---:|
| 完整渲染 | 1.5 / 3.0 / 4.5 | 3.3 / 4.6 / 25.2 |
| 每帧传 JPEG 的 CPU 推理段 | 0.95 / 1.23 / 1.62 | 0.93 / 1.04 / 1.10 |
| 每帧传 JPEG 全程 | 12.6 / 22.6 / 53.7 | 15.3 / 68.5 / 189.4 |
| 本机纹理传输、试色与同步 | 0.4 / 1.9 / 2.6 | 0.4 / 1.9 / 2.5 |
| 本机含视口绘制全程 | **1.7 / 2.8 / 6.4** | **3.3 / 5.5 / 16.8** |
| 24 次热首帧单独拟合 | 7.29 / 8.98 / 38.69 | 7.41 / 11.62 / 25.64 |
| 24 次热首帧全程 | 22.1 / 35.6 / 51.4 | 24.7 / 39.3 / 46.8 |

- 本机试色连续段按第 1 到第 96 帧完成时间计 24.00 和 24.01 帧/秒。按每帧计划时刻加 41.67 毫秒检查，两个场景合计 0/192 超期。每帧传 JPEG 的试验分别有 1/96 和 20/96 超期，含排程滞后，两条路径的编码条件不同。短段结果不能外推到长期高负载。
- 单次连续段的启动首帧为 27.0 和 22.7 毫秒。另做各 24 次热机首帧，分别有一次超过一帧。前一轮 NumPy 拟合时单次全程为 70.5 和 70.6 毫秒。又在同一进程交替测试两种拟合各 12 次，参数逐位一致，详见 audit.json。
- 服务冷启动 1100 毫秒。初次进入空场、候选、林道的试色分别用时 325.1、465.5、789.8 毫秒，含初次渲染准备。拱廊从空项目提议、确认，柱子 x 坐标由 −1 米换到 +1 米，重新校色耗时 21.8 毫秒，未计提案与场景加载。放弃后再提议、确认、撤销、保存、重开，输入和预览 PNG 均恢复为原候选。详情在 arch.json 的 changes，edit.responseMs 只记录原通道。
- 同一批 194 帧用原始 v4 对照，旧加速器的全部输出逐像素一致。新校色 CPU 和浏览器在 192 张图的单通道最大差为 1，平均绝对差分别 0.032 和 0.033。
- 连续段各采到 8 和 10 次进程样本，浏览器进程树工作集峰值约 966、1351 MiB，Python 约 47、47 MiB。整机 CPU 平均 99.8%、99.15%。整卡显存 2535 至 3430 MiB，最高利用率 39%，包括其他程序。网页实测原速回放 8.007 秒，192 帧无丢帧。前一轮禁用 GPU 的软件回放曾掉 51 帧，保留[当时的记录](file:///C:/Users/26349/Documents/ZaojingReview/PreviewSpeed-1213/appearance/playback-software.json)。播放器和推理分别计时。

## 证据与复跑

本轮证据位于 `C:\Users\26349\Documents\ZaojingReview\PreviewSpeed-1213\appearance2`。旧版 NumPy 首帧数据在同级 `appearance`。从本目录用新 PowerShell 进程运行 `powershell -NoProfile -File .\replay-look.ps1`，在专属目录下新建独立输出。沿用本机 v4 文件、现有 Python 环境、VS 2022 Build Tools、Node 依赖、Chrome、nvidia-smi、FFmpeg 与已有录制，首次运行需要这些本地输入。脚本不安装依赖。独立视口读取 `NeuralStream-1213/ui4/arch.zaojing` 和 `pattern-ui03/garden.zaojing`。基准占用本地 48237，结束即关闭本轮子进程。浏览器回放只读本地文件。

- [环境与权重指纹](file:///C:/Users/26349/Documents/ZaojingReview/PreviewSpeed-1213/appearance2/live/env.json) · [原版误差、拟合对照](file:///C:/Users/26349/Documents/ZaojingReview/PreviewSpeed-1213/appearance2/audit.json) · [快镜头画质和内存](file:///C:/Users/26349/Documents/ZaojingReview/PreviewSpeed-1213/appearance2/live/quality.json) · [固定输入](file:///C:/Users/26349/Documents/ZaojingReview/PreviewSpeed-1213/appearance2/fixed/scores.json)
- [拱廊时序](file:///C:/Users/26349/Documents/ZaojingReview/PreviewSpeed-1213/appearance2/live/arch.json) · [分项](file:///C:/Users/26349/Documents/ZaojingReview/PreviewSpeed-1213/appearance2/live/arch/stages.json) · [林道时序](file:///C:/Users/26349/Documents/ZaojingReview/PreviewSpeed-1213/appearance2/live/garden.json) · [分项](file:///C:/Users/26349/Documents/ZaojingReview/PreviewSpeed-1213/appearance2/live/garden/stages.json) · [整卡采样](file:///C:/Users/26349/Documents/ZaojingReview/PreviewSpeed-1213/appearance2/live-gpu.csv) · [原速播放](file:///C:/Users/26349/Documents/ZaojingReview/PreviewSpeed-1213/appearance2/playback.json)

## 研究依据

- [HDRNet 论文](https://research.google/pubs/deep-bilateral-learning-for-real-time-image-enhancement/)及[模型实现](https://github.com/google/hdrnet/blob/master/hdrnet/models.py#L47-L52)把参数预测与原尺寸应用分开。这里让同一镜头共享映射，省去跨帧参数跳动。
- [可训练引导滤波论文](https://openaccess.thecvf.com/content_cvpr_2018/papers/Wu_Fast_End-to-End_Trainable_CVPR_2018_paper.pdf)、[PyTorch 实现](https://github.com/wuhuikai/DeepGuidedFilter/blob/master/GuidedFilteringLayer/GuidedFilter_PyTorch/guided_filter_pytorch/guided_filter.py#L30-L48)与 [OpenCV 实现](https://github.com/opencv/opencv_contrib/blob/5.x/modules/ximgproc/src/guided_filter.cpp)启发了保留原分辨率引导信号的对照。这里直接使用原尺寸颜色，避免邻域跨轮廓传播。
- [图像自适应 3D LUT](https://pubmed.ncbi.nlm.nih.gov/32976094/)及[代码](https://github.com/HuiZeng/Image-Adaptive-3DLUT/blob/master/models.py#L251-L287)用于比较共享颜色变换的成本。本方案保留 v4 的颜色特征，用[交叉验证选岭回归强度](https://scikit-learn.org/stable/modules/generated/sklearn.linear_model.RidgeCV.html)，没有引入另一份模型。
- 对照 [BasicSR 光流变换](https://github.com/XPixelGroup/BasicSR/blob/master/basicsr/archs/arch_util.py#L113-L141)、[Falcor 时序重采样](https://github.com/NVIDIAGameWorks/Falcor/blob/759aad033ff610fb0d82c74f7e0a508d0096d5f2/Source/Modules/ReSTIRPathTracing/TemporalResampling.cs.slang#L102-L124)和 [Epic TSR](https://dev.epicgames.com/documentation/en-us/unreal-engine/temporal-super-resolution-in-unreal-engine)的历史有效性问题，加入相同机位回看和遮挡再现对照。当前试色不传递旧像素，未实现几何重投影。

以上仓库用于阅读与方法比较。新代码独立实现，工程和素材留在本机。
