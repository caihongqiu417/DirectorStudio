# 造境 · 512 × 288 时序预览加速

**后续画质试验**　[同机位原速对照](file:///C:/Users/26349/Documents/ZaojingReview/PreviewSpeed-1213/appearance2/compare.mp4) · [逐帧审片](file:///C:/Users/26349/Documents/ZaojingReview/PreviewSpeed-1213/appearance2/index.html) · [方法、接入、复现和局限](APPEARANCE.md)。新选项保留工程天空和灯光，只传首帧，在浏览器按原尺寸试色。画质和首帧耗时另测。下文记录保持原 v4 输出的版本。

**本机林道达到了 24 帧/秒。** 30 秒连续提交 720 张，720 张都在各自的 41.67 毫秒预算内返回。试色画布读回的 P50 / P95 / P99 为 11.2 / 14.6 / 16.0 毫秒，最慢 17.3 毫秒。独立浏览器视口使用 D3D11 绘图、CPU 推理，保留原材质稿、时序试色两栏。尚未替主程序启用。画质沿用原模型，铜柱发蓝、树冠发暗和回看色差仍能看到。

[打开本机审片页](file:///C:/Users/26349/Documents/ZaojingReview/PreviewSpeed-1213/review.html) · [30 秒实录](file:///C:/Users/26349/Documents/ZaojingReview/PreviewSpeed-1213/preview.mp4) · [拱廊往返](file:///C:/Users/26349/Documents/ZaojingReview/PreviewSpeed-1213/arch.mp4) · [可编辑拱廊](file:///C:/Users/26349/Documents/ZaojingReview/PreviewSpeed-1213/live02/reopened.zaojing) · [时延和机位](file:///C:/Users/26349/Documents/ZaojingReview/PreviewSpeed-1213/sustained02/soak.json) · [误差和资源](file:///C:/Users/26349/Documents/ZaojingReview/PreviewSpeed-1213/verified.json)

所有证据在 `C:\Users\26349\Documents\ZaojingReview\PreviewSpeed-1213`，下文称 R。审片页可离线打开。另两段 97 帧短片由同轨迹另拍的 JPEG 输入和预览画布 PNG 按 24 帧/秒合成，供反复查看。30 秒实录单独保留实际完成时刻。

## 主线接入

**先试现有 JSON 接口。** 在 `MapStudio/server/` 创建处理器处用以下实例，保留原来的 `temporalPreview`、同源检查、忙时拒绝、关闭和取消逻辑。这个版本使用子进程管道，不监听端口。它只获得算子收益。要复现上面的完整链路，请使用下方的二进制接口。

```js
import { FastTemporalWorker } from '../neural/fast/worker.mjs'
const video = new FastTemporalWorker(process.env.ZAOJING_STREAM_WEIGHTS,
                                     process.env.ZAOJING_VIDEO_PYTHON)
const output = await video.frame(input, controller.signal)
// 宿主退出或切换模型时调用 video.close()
```

[worker.mjs](worker.mjs) 继承原处理器。[pipe.py](pipe.py) 把原请求转给同一个时序通道。使用 [check.mjs](check.mjs) 对照原处理器，60 次有效返回的 JPEG 摘要、重置、校色和帧号全部一致，另测忙时拒绝、取消回收。兼容版另一次浏览器测试在 `pipe02/legacy-surface.json`，48 张缓存输入，推理 P50 / P95 为 1.99 / 2.85 毫秒，全程 18.8 / 24.9 毫秒，51.57 帧/秒，冷首帧 1422.4 毫秒。进程与负载条件不同，不能用这一轮概括直连性能。首次补测端口被其他服务占用，空闲后已重跑，未操作该服务。

**二进制直连。** [service.py](service.py) 是可单独运行的本机实验服务，固定 `127.0.0.1:48237`。[preview.mjs](preview.mjs) 可替换原请求端。在同源页面每个视口创建一个实例。基准页通过 `--bench` 提供打包的页面与只读资源。单独启动时仅有 POST 接口。已有工作台若从别的端口提供页面，须由宿主做同源转发，保留原有 Host 和 Origin 校验，对上游使用本机服务的 Host 和 Origin。这里没改公共路由，也没测转发新增时延。两种入口只启用一个。

```js
import { fastPreview } from '../neural/fast/preview.mjs'
const preview = fastPreview(separateCanvas, {codec:'blob', endpoint:'/preview'})
let generation = 0
function changed() { generation++; preview.reset() }
function afterDraw(viewCanvas) {
  void preview.request(viewCanvas,'surface',generation).catch(console.error)
}
// 若有已对齐彩色首帧，只在开头调用一次
// await preview.request(viewCanvas,'surface',generation,beautyCanvas,true)
```

- `blob` 用 OffscreenCanvas 异步输出 JPEG，质量 0.94。默认 `jpeg` 保留同步编码路径，便于比较。可另选 `rgba`，它会跳过有损编解码，像素和带宽均不同。三个选项都使用完整的 512 × 288 画面。输入按原版的中心 16∶9 取景。计时输入恰好是该尺寸，无额外缩放。
- 同源 POST `/preview` 使用 `application/octet-stream` 和 `X-Frame` JSON 头。头字段为 `stream,index,revision,pass,codec,bytes,calibrate`，可显式带 `reset`。线上 codec 为 jpeg 或 rgba。前 bytes 字节是输入，余下可选一张同尺寸同格式参考。响应体是同格式试色图，头中有帧号、重置、校色、推理和处理耗时。一次只处理一帧，忙时返回 429。单进程只保留一个当前流，交替发送不同视口会重置。
- 在视口画完、标记绘制前采集。忙时跳过，不积压。换工程、候选、放弃、确认、撤销、重做、跳剪、回拖、关闭预览时调用 changed，保留独立的显示版本号。正常连续运动保留记忆。输出不能覆盖几何、选取、碰撞、对象编号、保存数据或下一帧输入。此模块没有写工程的权限入口。
- 引擎侧可直接用 `from accelerate import FastStream`，然后 `net = FastStream(weights / 'surface.json')`、`result = net.step(bgr)`、`net.reset()`。8 位三通道 BGR，左上原点。一实例一条流。其它尺寸和首帧参考委托给原模型。原生路径限 Windows x64、AVX2 / FMA、局部残差 v4。无匹配硬件时直接选原 `Stream`，或使用 `service.py --reference`。

## 实测拆分

Windows、Ryzen 9 8945HX、RTX 5070 Ti Laptop 12 GB、Chrome 159.0.8154.58、Python 3.13.12、OpenCV 4.12、NumPy 2.2.6。OpenCV、BLAS 各单线程，OpenCL 关闭。CUDA 不参与推理。只读 `NeuralStream-1213/v4` 两份发布 JSON，未重训。材质 SHA-256 为 `ecec2b278a5915f5b760cd44a1d6f79b0cd973f117b08041e0a8531566956e37`，白模为 `b7dedaa82e6f232cd3747dc1318f4c379d3c8ffe3cea98d24244e11c5ce63d3f`。

**旧的 5.38 帧/秒不能直接用作加速倍数。** [原报告](../stream/README.md) 的 ui4 材质 47 张热帧，中位推理 31.50 毫秒，Python 进程内其余处理 18.26 毫秒，余下读画布、传输、解码与显示合计 123.97 毫秒。原报告记录的整机负载曾达 96–100%。本轮原接口在负载回落后也能达到 24。以下是相同机器、原穿门 `stream/turbo/frames/0024…0071`、同速率请求方式的复测。全部 PNG 先解码，随后每次等待浏览器动画帧、发一张并等待显示，吞吐含等待。无三维绘制。单位为毫秒，斜杠两侧分别是 P50、P95。

|预解码材质稿|推理|画布读取与准备|传输与排队|端到端|帧/秒|
|---|---:|---:|---:|---:|---:|
|原接口，paired02|2.59 / 3.13|3.5 / 3.9|7.09 / 8.40|16.0 / 18.1|58.01|
|直连原算子，reference02|2.53 / 3.14|3.5 / 4.3|2.65 / 3.33|11.2 / 13.0|59.67|
|直连融合，paired02|1.73 / 1.99|3.5 / 4.1|2.66 / 3.22|10.5 / 11.6|60.80|
|异步 JPEG 融合，blob|1.59 / 2.15|3.4 / 4.0|1.98 / 2.37|9.4 / 10.6|60.19|
|无损 RGBA 融合，paired02|1.60 / 2.11|0.2 / 0.4|11.82 / 30.10|14.2 / 32.1|51.26|

原接口保留原作者的 Playwright 请求拦截，直连去掉了这层。为排除这一差别，另做 `noroute/` 对照，两边都没有拦截。整机 CPU 采样均值分别约 62.5%、60.4%。原接口 18.8 / 22.2 毫秒，52.11 帧/秒，同步 JPEG 直连融合 14.6 / 17.4 毫秒，59.19 帧/秒。另一轮 `blobproof/` 异步 14.8 / 17.9 毫秒。短样本、不同系统负载、动画帧调度都会影响结果。原版首帧包含进程启动，paired02 为 217.2 毫秒，直连提前启动服务用了 273 毫秒，首个请求另耗 11.9 毫秒。

- `old-profile.txt` 中 48 帧共 208 毫秒，resize 与 addWeighted 共 90 毫秒，约占 43%。[fuse.cpp](fuse.cpp) 按原图每通道 4 × 4 求和并取最近偶数。重建只留两行浮点缓冲，把双线性插值、颜色相加和饱和转换放在一起，省去全尺寸浮点中间图。[accelerate.py](accelerate.py) 保留原来的 128 × 72 特征网格、光流、门控、历史和校色。融合后同批剖析为 115 毫秒。离线剖析包含采样开销，不能当作浏览器速度。
- 第一版独立计算两个插值权重，有少量取整差异。改为与本机 OpenCV IPP 相同的差分乘加，白模的 0.35 系数按双精度计算再回到单精度。复核 434 张次，包括材质、镜像、白模、首帧校色、JPEG、两条实景轨迹。与原版同输入的模型输出和历史逐元素一致。48 帧浏览器 JPEG 输入逐字节相同，同步和异步试色输出逐像素相同。此结论受本机 OpenCV 优化路径约束。跳过 JPEG 的 RGBA 对原链路 MAE 3.139，最大通道差 112。每方向传 589824 字节，异步 JPEG 实录中位约 79 KB，故保留 JPEG。
- 端到端从开始采集或调用 renderAt 到输出画布同步读回一个像素。读入含 GPU 同步、拷贝和发出前编码，draw 只计命令提交。传输用浏览器发出至收到响应体减去服务内处理时间估计，含调度、请求解析与管道。推理只计模型 step。各段分位数不能相加得到总分位数。帧率用首末完成间隔计算，分位数排除首张，采用向上取整排序。没有量显示器扫描、鼠标输入或完整编辑器 UI。

## 真实编辑、回看与长测

同一独立 SDK 视口，使用原三维渲染器和 D3D11，同一相机脚本。先横移 ±6 米，接着每帧绕目标转 7.5°，第 72 帧达到背面，再反向回看。短测第 96 帧清空历史。表中原版与直连均不拦截请求，短测为逐帧尽快提交，未人为限速。原作者的 SwiftShader 现场 0.114 帧/秒有不同绘图条件，不能据此计算收益。

|97 张现场画面|推理 P50 / P95|全程 P50 / P95 / P99|完成帧/秒|
|---|---:|---:|---:|
|拱廊原接口 old02|2.70 / 3.14|10.4 / 11.8 / 12.5|79.58|
|拱廊直连 live02|1.73 / 2.04|8.7 / 10.0 / 16.1|89.70|
|林道原接口 old02|2.31 / 2.77|13.4 / 15.0 / 16.0|62.60|
|林道直连 live02|1.38 / 1.89|10.9 / 12.7 / 13.7|77.74|

- [live.js](live.js) 从空工程把原拱廊配方作为候选呈现，测试会话模拟确认。铜柱从 X = −1 米换到 +1 米，预览响应 27.0 毫秒，原版 27.6 毫秒。材质稿改变 39840 个像素，试色改变 66784 个。放弃、重新提案并确认、撤销、保存重开，原稿和试色均恢复，像素差为零。冷空场第一次显示 1086 毫秒，候选首次显示 636 毫秒。已有林道直接只读打开 `pattern-ui03/garden.zaojing`，首次 show 到输出 1516 毫秒。只有测试工程保存到 R。
- 第 48 帧拱廊回到与首帧相同的输入，模型输出相对首帧 MAE 2.83，清空历史回看为零。林道第 48 帧输入自身 MAE 5.23，模型输出 7.02，植物随时间变化。拱廊硬切林道不清历史，首张相对独立预测 MAE 2.43，最大差 60，清空后为零。第 72 帧树冠占满画面，两栏都可见。测试没有单独测深度或遮挡面真值，不能证明新露出表面的真实材质恢复。
- 另按每张 41.67 毫秒排期，短片见两个文件夹的 `*-24.json`，两版均无超时。长测用林道循环 7.5 次共 30 秒，持续运动，不重置历史。第一轮 `sustained/soak.json` 第 262 帧的读取与准备 39.2 毫秒，整帧 46.2 毫秒。720 张有一次超期，浏览器 MediaRecorder 只保存 717 张。第二轮 `sustained02/` 改成异步 JPEG 和逐张送入 WebCodecs VP8，保留每帧实际时间。系统同时更空闲，不能把改善全归给编码。第二轮推理 1.44 / 1.81 / 2.09 毫秒，读入 4.3 / 7.6 / 9.0 毫秒，全程 11.2 / 14.6 / 16.0 毫秒，完成间隔 41.6 / 45.4 / 47.1 毫秒。每帧完成时刻均早于其计划开始加 41.67 毫秒。实录和两段短片在 Chrome 各按 1 倍速完整播放，解码 720、97、97 张，均未报告丢帧。见 `playback.json`。
- [resource.py](resource.py) 每约 250 毫秒采样进程树。第二轮共 114 次，整机 CPU 均值 8.37%，浏览器、Python 处理器、测试驱动的峰值工作集分别约 1246、49、335 MiB，平均 CPU 消耗约 0.51、0.08、0.01 个逻辑核。工作集求和包括共享页。整卡占用从 8329 到峰值 8882 MiB，最低剩余 3063 MiB，利用率峰值 41%。`sustained02-gpu.csv` 每 500 毫秒记录全卡，包含其它程序，不能当作进程专属显存。未测试满负载下的持续保障、连续多视口、更高分辨率、独立引擎或大模型生成细节。

## 复现

在本目录运行，已有 MSVC 2022 x64 Build Tools、Node 24、项目原有 esbuild 与 Playwright Core、Chrome、FFmpeg / FFprobe、现有 stream/env 的 NumPy、OpenCV 与 psutil。只读 Review 下原数据。完整复测会在 R 下建新子目录，先确认显卡有余量，使用唯一环回端口 48237。若端口被占用，不干预现有服务。

```powershell
pwsh -NoProfile -File .\replay.ps1
```

仅使用已有证据核对或构建处理器时不需要端口。以下在本地专属目录生成一份新的 DLL。最后两条会刷新 R 中本专项的测试报告。

```powershell
$review = Join-Path $env:USERPROFILE 'Documents\ZaojingReview'
$r = "$review\PreviewSpeed-1213"
$env:TEMP = $r
$env:TMP = $r
$env:MAP_DIST = "$r\dist"
$env:PYTHONDONTWRITEBYTECODE = '1'
$env:ZAOJING_VIDEO_PYTHON = "$review\stream\env\Scripts\python.exe"
$env:ZAOJING_STREAM_WEIGHTS = "$review\NeuralStream-1213\v4"
.\build.cmd
node check.mjs $r
& $env:ZAOJING_VIDEO_PYTHON -I -B verify.py $r
```

独立接口用 `& $env:ZAOJING_VIDEO_PYTHON -I -B service.py $env:ZAOJING_STREAM_WEIGHTS`。复测脚本自行管理进程，不要与独立接口同时启动。测试页的 CSP 会拦截 Zod 的动态函数能力探测，回退路径可用。录制后离线封装采用实际时间戳，审片页构建和回放见 [review.mjs](review.mjs)。

设计参考了 [ReBotNet 的递推方法](https://openaccess.thecvf.com/content/WACV2025/papers/Valanarasu_ReBotNet_Fast_Real-Time_Video_Enhancement_WACV_2025_paper.pdf)、[OpenCV DIS 实现](https://github.com/opencv/opencv/blob/4.x/modules/video/src/dis_flow.cpp)、[Epic 游戏渲染与视频传输的分工](https://dev.epicgames.com/documentation/en-us/unreal-engine/overview-of-pixel-streaming-in-unreal-engine) 和 [Canvas 上下文选项](https://developer.mozilla.org/en-US/docs/Web/API/HTMLCanvasElement/getContext)。保留了 [原时序实现](../stream/temporal.py) 的推理定义和训练产物，场景名与道具配方只出现在测试代码里。
