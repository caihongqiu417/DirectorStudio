# 造境 · 本机时序试色

**建议优先试材质稿，保留一键回原版。** 同机位首帧校色改善了三个场景的平均颜色误差。白模仍会丢掉窗灯、树叶和地面纹理。回到原处时，颜色比普通材质稿更容易变。这里的 CPU 软件绘制加试色只有 0.114 帧/秒，暂时达不到交互预览要求。

[本机审片页](file:///C:/Users/26349/Documents/ZaojingReview/NeuralStream-1213/review.html) · [林道](file:///C:/Users/26349/Documents/ZaojingReview/NeuralStream-1213/garden-key/compare.mp4) · [穿门](file:///C:/Users/26349/Documents/ZaojingReview/NeuralStream-1213/house-key/compare.mp4) · [白模漫游 29.875 秒](file:///C:/Users/26349/Documents/ZaojingReview/NeuralStream-1213/passage-key/compare.mp4) · [可编辑拱廊](file:///C:/Users/26349/Documents/ZaojingReview/NeuralStream-1213/ui4/arch.zaojing)

交付目录是 `C:\Users\26349\Documents\ZaojingReview\NeuralStream-1213`。若本地链接受限，直接打开其中的 `review.html`。下面简称这个目录为 R，上一级称为 Review。模型、缓存、原始数据和所有复测输出均在 R，合计约 0.75 GB，其中两套最终权重合计约 15 KB。已有工程、既有模型和训练素材只读。主窗口和公共服务入口没有修改。

## 最小接线

1. 在服务创建视频处理器的位置选择 [TemporalWorker](worker.mjs)。它继承 [VideoWorker](../../server/video.mjs) 的进程、超时回收和关闭协议。每次启用一个后端，保留原 `/api/frame` 同源、取消和忙时返回 429 的逻辑。下面是宿主选择新后端的示意，代码没有替主线切换默认值。

```js
// 服务端，从 MapStudio/server/ 引入
import {TemporalWorker} from '../neural/stream/worker.mjs'
const video = new TemporalWorker(process.env.ZAOJING_STREAM_WEIGHTS, process.env.ZAOJING_VIDEO_PYTHON)
// 已有路由内，input 是解析后的 JSON
const output = await video.frame(input, controller.signal)
// 退出或换模型时调用 video.close()
```

2. 在预览开启时建立一张独立画布，在原视口画完、选框绘入之前请求一次。不要等待它画完才允许用户编辑。预览开关和换镜头时清空画布。下例在宿主已选择时序后端时使用。

```js
import {temporalPreview} from '../neural/stream/preview.mjs'
const preview = temporalPreview(separateCanvas)
let generation = 0
function changed() { ++generation; preview.reset() }
function picture(canvas, pass) {
  // pass 只用 'surface' 或 'block'。忙时跳过，不堆积旧画面。
  void preview.request(canvas, pass, generation).catch(console.error)
}
// 可选，同一相机、同一时刻的彩色画布，仅在片段开始时给一次
// await preview.request(proxyCanvas, 'surface', generation, colourCanvas, true)
```

- 每个视口独立实例。换作品、预览新提案、放弃、批准、撤销、重做、跳剪、回拖、改输入层、离开预览时调用 `changed()`。提案预览期间 Session.revision 可能不变，所以单独用显示版本。关闭后停止调用 picture。多窗口共享同一个 worker 时切换窗口会清空历史。
- [preview.mjs](preview.mjs) 做中心 16∶9 裁剪和 512 × 288 JPEG。返回图独立显示，禁止用作深度、选取、碰撞、ID、保存、导出或下一帧代理。几何与编辑事务仍由三维宿主控制。首帧校色不会改变磁盘权重。
- 传输与原接口兼容，增加 `pass, stream, index, revision, reset?, first?, calibrate?`。stream 是每次开启时新建的随机串，index 为连续的非负整数。first 和 image 都是去掉数据头的 base64 JPEG。首次提供 first 需要新流或显式 reset，返回的是给定首帧，下一张开始预测。calibrate 决定是否用首帧额外拟合颜色。steps 保留接口兼容，变化会重置，不表示本网络的推理步数。只传旧版 image 和 steps 时默认按材质稿逐张隔离，不会把多个无标识客户端的帧混在一起。故实现连续试色需要同时接入客户端。现有 UI 的扩散强度、显存文案不适用于本后端。
- 使用 `-I` 的 Python 必须在环境内安装 NumPy 和 OpenCV。无需 CUDA、PyTorch、模型服务或外网。替换同架构权重时把两个 JSON 放在同一目录，文件名固定为 block.json 和 surface.json，关闭旧 worker 后新建实例。不同架构按 `enabled / active / frame / close` 替换，测试脚本只依赖这层和本地帧格式。也可直接使用 Python 的 `Stream(path).step(bgr)`，颜色顺序 BGR、8 位、左上原点，单实例单视口，剪辑点调用 reset()。

## 做了哪些实验

只读 Review 下的 `stream/turbo` 造境采样，原工程是 `autumn/mountain.zaojing`。只用 0–23 帧的环绕视角训练，每个输入层单独训练。24–71 帧穿过房子后倒退回原位，6 帧/秒，24 对机位。这个片段参与了多轮模型选择，不作为独立泛化证据。镜像试验只翻转网络输入，输出翻回后与原几何一一比较，结果在 R/mirror。材质时序的 MAE 从 24.438 变为 24.456。

另外在独立浏览器中从空工程创建拱廊，保存重开，并读取别人的已保存林道 `pattern-ui03/garden.zaojing`。两个场景各用保存机位，保持目标不变，眼点沿 X 从 −3 米偏移到 +3 米，再原路返回。16 帧，8 对机位。用 [现有采集视口](../../tests/sequence.ts) 分别画白模、材质、成景并留深度、ID、法线、相机。未用这两段更新基础权重。拱廊是自动化脚本通过真实 SDK 的 Session 和视口创建，未手工点选主编辑器。脚本只在独立会话里模拟批准。新建场景后把铜柱从 X = −1 米移到 +1 米，放弃后原版和试色均恢复，接着确认换位、撤销、保存和重开。原图有 39,846 像素变化，试色有 66,704 像素变化，放弃后均为 0。颜色变化范围超过物件轮廓，不能把结果当成局部编辑蒙版。

### 质量与时序

下表同帧对照完整成景，采用 [原有评分函数](../../tools/learn_preview.py)。测试彩色首帧时，给定片段第 1 张成景，排除这张及回程同机位末张。穿门余 46 帧，林道、拱廊各余 14 帧。逐张对照固定同一套权重和首帧校色参数，只关闭历史输入。MAE 为 8 位 RGB 绝对误差，SSIM 为亮度相似度。除 SSIM 外越小越好。

|片段与输入|MAE|SSIM ↑|相邻变化误差|遮挡后再显露 MAE|回看变化误差|
|---|---:|---:|---:|---:|---:|
|穿门 · 普通材质|42.74|0.587|4.26|37.37|2.26|
|穿门 · 校色后关闭记忆|20.77|0.705|7.55|25.76|2.36|
|穿门 · 校色加时序|19.53|0.718|7.17|25.40|7.37|
|林道 · 普通材质|44.46|0.635|6.18|39.93|4.44|
|林道 · 校色后关闭记忆|16.12|0.726|8.52|18.23|4.78|
|林道 · 校色加时序|15.47|0.730|8.11|18.32|6.92|
|拱廊 · 普通材质|23.57|0.808|1.62|22.22|0.00|
|拱廊 · 校色后关闭记忆|18.37|0.820|3.76|16.08|0.00|
|拱廊 · 校色加时序|17.44|0.818|3.86|15.83|7.09|
|穿门 · 白模校色加时序|24.97|0.482|7.82|29.98|5.51|
|林道 · 白模校色加时序|26.25|0.351|11.11|26.55|9.35|
|拱廊 · 白模校色加时序|24.75|0.628|6.62|35.25|8.32|

- 同一份白模和材质稿独立测。这个网络主要改善色调。以林道为例，加入历史只把校色材质误差从 16.12 降到 15.47，不能把从 44.46 开始的所有收益都算给记忆。拱廊不给首帧时，试色 31.37，普通材质 23.69，跨工程有退步。
- 变化误差用相机与毫米轴向深度重投影，在连续可见区域测相邻颜色变化与成景变化的差。再显露要求上一帧被更近的另一 ID 遮挡，此处在往程同机位也可见。三段分别有 32,546、76,573、23,313 个这类像素。只看刚露出的较大集合，材质校色时序误差为 23.81、20.42、16.31。风动、同 ID 自遮挡和边缘混色会影响计分。回看按匹配机位比较两次颜色变化与成景变化的差。这没有测出三维顶点位移。
- 穿门第 34 帧白模试色丢窗灯、地面偏红。材质校色试色在 25 和 70 帧的回看误差最高，为 11.50。林道第 3 帧叶色单一，7 帧的材质相邻变化误差为 12.24。白模漫游第 120 帧窗格模糊，360 帧树种难分。颜色问题可在输入 PNG 和 CPU 网络输出中直接比较，本轮没有对 GPU 绘制事件做 RenderDoc 定位。

### 性能与边界

Ryzen 9 8945HX，Windows，CPU 推理，OpenCV 单线程，关闭 OpenCL。初查 RTX 5070 Ti Laptop 整卡已占 10,980 / 12,227 MiB，已有 Python、llama-server 等进程，未另用 GPU，未停其他服务。系统有并发工作，数次观察 CPU 占用 96–100%。训练与离线用 Python 3.14.2、NumPy 2.4.4、OpenCV 4.13。浏览器子进程用既有 stream/env Python 3.13、OpenCV 4.12。下表为最后一次 ui4，不能用早期较快的轮次替代。帧率按首张完成到末张完成的时间差，P50、P95 排除首张。

|测量范围|首张 ms|P50 / P95 ms|帧/秒|
|---|---:|---:|---:|
|512 × 288 材质稿，48 张 PNG 预解码后浏览器往返，冷启动|3816.7|178.1 / 223.8|5.38|
|同上，白模，进程已热|137.0|123.6 / 159.3|7.29|
|同上，材质稿加首帧校色|2870.5|188.3 / 227.0|5.15|
|SwiftShader 现场画拱廊、浏览器往返和画布同步，10 帧|8716.1|8603.7 / 9617.6|0.114|
|白模漫游 480 × 264，仅网络与对齐，首帧初始化|38.27|25.97 / 42.88|35.26|
|同上，加首帧校色|50.36|37.46 / 61.68|24.80|

浏览器每次绘制请求在上一张结束后发出，包含画布读取、JPEG、本机传输、解码、显示和读回一个像素，不含显示器扫描。预解码行不画三维。首帧校色的浏览器首张包含参考处理，离线两行则从第一个预测帧开始计，校色初始化另耗 194 ms。现场换位从提出方案到第一张新预览 **17,546 ms**，其中 Python 处理 65.74 ms，等待软件渲染和同步占用的时间未单独分解。无 GPU 交互结论。

Review/eden/autumn-passage 的白模 MP4 是 1280 × 704、24 fps，共 717 帧。按原比例缩到 480 × 264，以 cover.png 初始化。第 0 帧直接显示给定参考，1–716 帧连续预测，未补帧。含解码和写出两个 MP4，普通初始化用 96.62 秒，额外校色用 99.42 秒。视频按 29.875 秒播放，不代表渲染速度。八个并排文件经 FFprobe 核对帧率、数量、时长，Chrome 预加载后按 1 倍速回放。软件解码仍报告六个短片各掉 1 帧，两段长片各掉 9、20 帧，见 playback.json。原始短片逐帧 PNG 和完整 MP4 仍可逐帧复查。

## 模型与迭代

- [EdenLive 实时服务](https://github.com/VAST-AI-Research/EdenLive/blob/main/realtime/README.md#system-requirements) 公开配置要求 Linux 和至少 80 GB 显存。没有拉取或运行该大模型，复用了 [已有输入包](../../docs/EdenLive输入.md)。本地已有 SD-Turbo + TAESD 是 [逐帧图生图](../../tools/live_preview.py)，这轮只核对文件和既有报告，未占用这些权重。
- [ReBotNet 论文](https://openaccess.thecvf.com/content/WACV2025/papers/Valanarasu_ReBotNet_Fast_Real-Time_Video_Enhancement_WACV_2025_paper.pdf) 和 [代码](https://github.com/jeya-maria-jose/rebot-net) 使用前次预测做递推。[NSRD 论文](https://openaccess.thecvf.com/content/CVPR2024/papers/Li_Neural_Super-Resolution_for_Real-time_Rendering_with_Radiance_Demodulation_CVPR_2024_paper.pdf) 和 [仓库](https://github.com/Riga2/NSRD) 将光照和细节分解，目标是实时渲染超分辨率。另参考 [Intel 时序去噪与超采样](https://www.intel.com/content/www/us/en/developer/articles/technical/temporally-stable-denoising-and-supersampling.html)。这些资料提供设计依据，没有借用其权重、速度或质量成绩。
- 本实现对每种输入本地训练 324 个参数。外观网络 12→16→3，输入为 BGR、两种邻域均色和三种局部纹理量。记忆门网络 6→8→1，从亮度、纹理、光流对齐前后的颜色与纹理差估计历史权重。两支均用 ReLU 隐层和 sigmoid 输出。OpenCV DIS 向上一帧找对应，越界时历史为零权重。对齐上一帧的递归色差，和本帧预测色差按学习的权重合并。色差在宽高各约 1/4 的尺度计算，放大后加回本帧输入。材质稿保留原始对比，白模只保留 35% 明暗以减轻过曝。该比例是设计选择，不能由灰白墙面推断真实材质。没有输入题材、对象名称、绝对位置、相机、帧号或真值深度。
- 四步反向传播，训练时按最近邻跟踪单个像素，推理时双线性取样。轨迹来自实际相邻帧和单帧平移裁片，部分做 JPEG 压缩，25% 的链用成景起始。随机种子 347、批量 512、Adam 2500 步。损失含颜色、相邻差分、未给定首帧时的路径依赖惩罚。可选 48 中心径向基函数头，利用同机位彩色首帧在代理颜色和局部上下文上拟合低频校正。每次清空时删除这组临时参数。仅用首帧时效果会随运动衰减。首帧错位、有跳剪、跨季节或换灯光时应主动重置。
- R 下 v1/house1 是全分辨率 RGB 递推，穿门材质 SSIM 0.628，门窗模糊。v2/house2 改成传递色差，SSIM 0.667，但回看误差从 8.81 升到 9.54。v3/house3 增加路径惩罚后 SSIM 降至 0.641。v4/house4 将低分辨率邻域从 9、33 像素缩为 3、9，限制远处颜色对门槛等局部的影响。SSIM 0.689、回看 6.75，最终使用这版。对应参数分别是 `--mode rgb --stability 0`、`--mode broad --stability 0`、`--mode broad`、默认值。v4 是实验编号，序列化格式为 `zaojing/causal-delta@3`。

## 证据和复现

用默认命令在 check-v4 重训过一次，两套权重的 SHA-256 均与 v4 一致。ui2 与 ui4 中拱廊的压缩包摘要不同，解包核对 world.json 内容相同。[进程接口测试](check.mjs) 已验证同一帧有无历史的结果不同，流切换、版本变化、跳帧和清空都会恢复冷启动结果，校色状态不跨层，取消和忙时拒绝生效。

|R 下的位置|内容|
|---|---|
|v4/|两份 JSON 权重、训练帧摘要与训练日志。block SHA-256 为 b7dedaa82e6f232cd3747dc1318f4c379d3c8ffe3cea98d24244e11c5ce63d3f，surface 为 ecec2b278a5915f5b760cd44a1d6f79b0cd973f117b08041e0a8531566956e37。|
|house4、arch、garden 及 house-key、arch-key、garden-key|每帧原图、成景、关记忆对照和时序输出。report.json 有逐帧时延、各类误差与权重摘要。compare.mp4 为对应的并排视频。带 key 的结果额外保留只初始化、不校色的 Seed 输出。|
|arch-input、garden-input|新采集的视口和几何平面、相机、键表。拱廊采集使用早期 ui2/arch.zaojing，最终 ui4 是相同配方重建的独立会话。|
|ui4/|最终浏览器往返与换位时序、重开工程和空白、候选、移动、恢复四对图片。ui1、ui2 为排错过程，ui1 只跑到缓存往返，ui2 的恢复标志曾被同名计时覆盖，后改为 timings 并在 ui4 重测。|
|passage、passage-key|分别只初始化、加首帧校色。output.mp4 为输出，compare.mp4 为对照，clip.json 记录原始输入位置、摘要、时延和输出规格。|

在 MapStudio/neural/stream 下执行。需要现有开发依赖、Python 的 NumPy、OpenCV、Pillow、微软雅黑、Chrome 或 Edge 与 FFmpeg。下面在 R 内另起新目录，避免覆盖证据。仅 bench.mjs 临时监听 127.0.0.1:48231，浏览器资料写 TEMP，esbuild 在内存中构建。先结束一轮再启动下一轮。软件绘制大型场景可能耗时很久。

```powershell
$review = Join-Path $env:USERPROFILE 'Documents\ZaojingReview'
$run = Join-Path "$review\NeuralStream-1213" ([guid]::NewGuid().ToString('N'))
$env:TEMP = "$run\tmp"
$env:TMP = $env:TEMP
$env:MAP_DIST = "$run\dist"
$env:CUDA_VISIBLE_DEVICES = '-1'
$env:PYTHONDONTWRITEBYTECODE = '1'
$env:ZAOJING_VIDEO_PYTHON = "$review\stream\env\Scripts\python.exe"
$env:ZAOJING_STREAM_WEIGHTS = "$run\v4"
New-Item -ItemType Directory -Path $env:TEMP -Force | Out-Null
$house = "$review\stream\turbo"
python -B train.py $house "$run\v4"
node check.mjs "$run\v4" $house
node bench.mjs "$run\v4" "$run\ui4" $house
node bench.mjs "$run\v4" "$run\arch-input" "$run\ui4\arch.zaojing" record
node bench.mjs "$run\v4" "$run\garden-input" "$review\pattern-ui03\garden.zaojing" record
python -B evaluate.py $house "$run\v4" "$run\house4"
python -B evaluate.py $house "$run\v4" "$run\mirror" --flip
python -B evaluate.py $house "$run\v4" "$run\house-key" --anchor
foreach ($name in 'arch','garden') {
  python -B evaluate.py "$run\$name-input" "$run\v4" "$run\$name" --start 0 --end 16
  python -B evaluate.py "$run\$name-input" "$run\v4" "$run\$name-key" --start 0 --end 16 --anchor
}
foreach ($name in 'house4','house-key','arch','arch-key','garden','garden-key') {
  python -B clips.py proof "$run\$name"
}
$film = "$review\eden\autumn-passage"
python -B clips.py infer "$film\recording.mp4" "$run\v4\block.json" "$run\passage" --first "$film\cover.png"
python -B clips.py infer "$film\recording.mp4" "$run\v4\block.json" "$run\passage-key" --first "$film\cover.png" --calibrate
python -B review.py $run
node playback.mjs $run
```

只跑任意恒定帧率简模视频时可直接使用 `python -B clips.py infer 输入.mp4 权重.json 新目录`，可选 `--first 对齐首帧.png --calibrate`。需要与代理相同的原始宽高。脚本只保留视频轨，最长宽度 480，处理无剪辑单段。面对无关场景、快速移动、细密遮挡或需要持续精确回看的工作，应保持原版可见并逐项核验。
