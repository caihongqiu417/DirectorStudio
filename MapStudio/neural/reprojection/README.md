# 造境 · 几何重投影与逐帧复核

主线可把 [preview.ts](preview.ts) 放在异步模型输出和独立预览小窗之间。先保留原图切换，建议默认关闭历史融合。实测镜头移动时更稳定，但同机位回看误差有上升，CPU 耗时也明显。模块只输出预览 RGBA 和每像素的判定，完全不写工程、拾取、相机、碰撞或导出。没有改公共入口，没有启停任何服务。全程不需要端口，48232 留空。

## 怎么接

已有 [PreviewFrame](../../sdk/preview.ts) 可直接传。外部模型按原来的方式生成本帧，接入方把结果解码成和几何图层相同尺寸、左上起算的 RGBA8。下面的 24 是采集时间线每秒的帧数，按实际工程传入。

```ts
import {createPreview} from './neural/reprojection/preview.js'
import type {PreviewFrame, PreviewProvider} from './sdk/preview.js'

export function connect<T>(provider: PreviewProvider<T, Uint8Array>,
                           show: (rgba: Uint8Array) => void) {
  const preview = createPreview({fps: 24}, provider)
  return {
    draw(frame: PreviewFrame<T>, index: number, scope: string, cut = false) {
      return preview.submit(frame, {frame: index, scope, cut}, out => show(out.rgba))
    },
    close() { preview.clear() }
  }
}
```

- 每个窗口创建一条流。scope 同时标明工程、原版或待确认提案 ID、模型及参数。丢弃、关闭、换工程、切回原图或手动跳播时调用 clear。用拍摄序号和拍摄时间提交，不能用响应的到达顺序。SDK 会先挡住迟到的结果。捕获平面在提交完成前保持只读。
- 同步接入只需 `const h = createHistory({fps: 24})` 和 `h.push(frame, rgba, {frame: index, scope, cut})`，从 [history.ts](history.ts) 导入。相机和几何来自同一次拍摄。输入只有当前增强图和几何，成景只给打分程序。返回的 reset 为整帧重置原因，mask 每像素一个字节，按导出的 labels 解读，0 表示允许融合。旧图仅留一帧，复制存储，不依赖上游缓冲的寿命。
- 默认为 revision 改变就整帧重置。只有完整掌握局部影响时才传 `changed: ['对象键', ...]`。须含新旧位置关联物件和派生实例，前一帧命中或当前帧命中都会拒绝。全局光照、地形、材质联动、阴影影响范围不明时省略 changed，递增 revision。若上游模型也有记忆，切镜和改动时同步清空模型历史。本模块不能消除上游已烘进当前输出的旧影。
- 该接口要求有当帧结果。缺结果时显示原版或暂不更新，恢复时提交真实拍摄序号。只有 JPEG 和提示词的旧接口还缺几何平面，不能仅凭图片调用。模型输入和几何必须使用相同裁剪、镜头和分辨率，避免拿原视口的投影配中心裁剪后的图。

### 数据、阈值与失效

沿用 [表面采样器](../../renderer/surfaces.ts) 的右手米制、Y 向上、相机看向局部负 Z。WebGL 透视或正交矩阵按列存储，cameraToWorld 是刚体变换。depth 是沿相机轴的正深度，单位毫米，ID 和深度都是 RGB24 低字节在红通道。0 为背景，1、2 分别为地形和全局水，其他编号查各自的 keys，不能直接跨帧比较编号。normal 是相机空间方向映射到 RGB8。

用当前像素中心和轴向深度反投影，经相对相机变换投到前帧。四个双线性采样点中，所有有贡献的点都要在同一物件上、深度接近、法线一致。这样能拒绝同一物件的自遮挡，也避免把前后层平均成看似正确的深度。拒绝时逐字节保留本帧。默认参数都是可调的实验取值。

| 参数 | 默认值与用途 |
| --- | --- |
| fps、maxGapFrames | fps 必填。帧号不连续、时间倒退或停住、间隔超过 1.5 个采样周期时整帧清空 |
| cut、maxTurnDegrees、minOverlap | 明确切镜时传 cut。相对旋转超过 45°、有几何的像素投回前帧画内的比例低于 15% 时也清空。尺寸变更、透视与正交互换、纵向投影倍率突变到两倍或一半亦清空 |
| depthPixels、normalDegrees | 深度容差取 1 毫米加上旧机位该深度处一个水平像素的世界宽度。法线相差超过 30° 时不使用 |
| history、colorLimit | 历史最高权重 0.6。三个 8 位颜色通道最大差值除以 48 得到 r。r ≥ 1 直接拒绝，否则权重乘以 (1 − r²)²，保留当前 alpha |

依据 [Yang 等的时域抗锯齿综述](https://research.nvidia.com/labs/rtr/publication/yang2020survey/) 将重投影、验证和混合分开。对照 [AMD FSR2 源码](https://github.com/GPUOpen-Effects/FidelityFX-FSR2) 及[切镜约定](https://gpuopen.com/manuals/fidelityfx_sdk/techniques/super-resolution-temporal/) 保留主动重置。参考 [Epic TSR 的遮挡与历史判定](https://dev.epicgames.com/documentation/en-us/unreal-engine/temporal-super-resolution-in-unreal-engine) 单列像素区域复核。这里只实现相机驱动的 CPU 验证，无运动向量、帧生成或超分辨率。

## 交付和实测

本机证据根目录为 `C:/Users/26349/Documents/ZaojingReview/NeuralReturn-1213/`。直接打开 [index.html](file:///C:/Users/26349/Documents/ZaojingReview/NeuralReturn-1213/index.html) 可播放和定位。每组下有 report.json 和 frames.json，后者含前帧使用与拒绝数量、相机输入摘要或合成事件、处理毫秒和逐帧分数。真实数据共 264 次处理，合成四组共 576 次。不同模型重复使用同一条路径，不能充当 840 个独立样本。

| 目录 | 采用内容 | 帧间残差 ↓ | 同机位回看误差 ↓ | 亮度 SSIM ↑ |
| --- | --- | --- | --- | --- |
| return-surface | 材质输入，已有 SD-Turbo surface3 | 15.48 → 13.66 | 4.75 → 5.79 | .359 → .365 |
| return-block | 白模输入，已有 SD-Turbo block2 | 15.88 → 13.95 | 4.95 → 5.99 | .159 → .160 |
| return-network | 另一工程已有逐像素试色结果 | 3.25 → 3.20 | .86 → 1.82 | .658 → .658 |
| stream-still | 独立研发线 house1 的 blockStill | 7.72 → 7.15 | 2.81 → 3.49 | .500 → .503 |
| case-main | 解析盒体，人工噪声标准差 10 | 10.09 → 6.83 | 11.29 → 8.95 | .788 → .830 |

表中从当帧输出到几何重投影。实景为造境已有工程的真实渲染捕获，按每秒 6 帧原采样播放。前三组保留完整 72 帧，24 帧处明确切镜。评分统一取第 24 至 71 帧，含 47 个相邻对和 24 对同机位往返，独立模型只读这 48 帧。house1 通过原始捕获 SHA-256 和白模逐像素比对后才接入。所有模型均只读取已落盘的图像，不启动或加载模型。原 monitor.json 的时间仅作为 priorMeasurement 和 priorTotalMs 保存，不混入新测量。

- **实景复看**。第 32 至 34 帧与回程 62 帧见 recheck.jpg。材质原版能透过门洞，模型画出一扇关上的门，重投影无法补回通道。直接叠帧虽把帧间残差压到 12.40，却把回看误差推到 15.71。第一轮 pilot2 只限制颜色变化上限，残差 12.09、回看误差 6.93。第二轮直接拒绝大色差，降低回看损失，代价是帧间抑制较弱。实景原始输出在回看方面仍占优。
- **再显露**。沿用 [独立 NumPy 评分](../../tools/learn_preview.py)。同一几何点相邻帧之差再减成景之差，取 8 位 RGB 绝对均值。回看也减去真实成景变化，机位按矩阵保留六位小数匹配，最多记 64 个机位。显露看前帧四点均是另一非零 ID 且更近的区域。材质和白模共用的路径有 201,268 个显露像素次，逐像素试色路径有 166,716 个。各组均 0 个使用旧图，增强结果保持本帧原值。显露区域仍可能画错，例如材质模型的显露误差仍为 47.42。真实数据评分不覆盖同 ID 自遮挡和边缘混合，另由单测覆盖。
- **编辑复看**。scenes 下的 .zaojing 均经 SDK 确认并重开。由空白搭建四个物件，换色、撤销、重做、横向换位、撤销。另从 pattern-ui03/garden.zaojing 的 128 对象副本试换色、放弃、采用、撤销与重做，原文件哈希不变。花园用于验证编辑协议，未另拍花园视口。case-main 为确认后的盒体和地面的 CPU 射线重放，320 × 180、24 fps，第 82 帧换色，97 帧交换位置，102 帧撤销，107 帧模拟序号缺口，112 帧切背面，130 帧未标记急转。test-main.jpg 和 review-1.jpg 可定位。
- **几何真值**。从前帧相机朝当前命中点重新发连续射线判断前景遮挡。原位、case-mirror 镜像、case-large 五倍和 case-small 四分之一各有 34,921 个显露及 37,043 个编辑像素次，重叠去重后各 62,055 个，均无误用历史。相同位置直接叠帧会改变 62,055 个。四组几何残差分别为 6.83、6.83、6.85、6.76。第 97 帧编辑覆盖 10,474 个像素，另有 36,272 个允许融合。整帧重置与本帧输入的差异像素为零。人工噪声由固定种子生成，仅用于已知真值对照。
- **耗时**。Windows 11，Ryzen 9 8945HX，Node 24.13，Python 3.14.2，NumPy 2.4.4，OpenCV 4.13，OpenCL 关闭。多项任务并行的本机墙钟测量。512 × 288 材质组评分段重投影 P50 / P95 为 132.7 / 210.9 ms，480 × 270 逐像素组为 85.5 / 134.9 ms。只计 CPU push 调用含拷贝，排除重置帧，报告 kernelFps 是全段处理次数除以累积调用时间。没有计入渲染、读回、推理、传输、播放，不构成端到端实时指标。当前建议用工作线程离线复核。
- **适用限制**。相机移动假定表面静止。蒙皮、风动叶片、透明或反射表面、阴影变化和亚像素细节仍有误判风险。小幅同构图切镜须显式通知。本轮只用 CPU 与软件解码，未在 GPU 进程中复现，因此没有 RenderDoc 绘制事件或像素历史。判定证据来自已捕获的几何平面、独立射线和每帧原因图。

## 本机复现

在 MapStudio 目录执行。使用工程已有的 three、tsx、TypeScript、fflate、playwright-core，另需 Python 的 NumPy、OpenCV、Pillow 和 PATH 上的 Node、FFmpeg、FFprobe。默认文字使用系统微软雅黑，其他环境可设 REVIEW_FONT。所有产物均写新目录。已有实测的输出目录名见上文。

```powershell
$review = Join-Path $env:USERPROFILE 'Documents/ZaojingReview'
$out = Join-Path $review ('NeuralReturn-1213/run-' + [guid]::NewGuid().ToString('N'))
$env:TEMP = $env:TMP = "$out/tmp"
$env:MAP_DIST = "$out/dist"
$env:PYTHONDONTWRITEBYTECODE = '1'
$env:PYTHONUTF8 = '1'
New-Item -ItemType Directory -Force "$out/tmp","$out/dist" | Out-Null
$src = 'neural/reprojection'
node node_modules/typescript/bin/tsc --noEmit --strict --skipLibCheck --target es2022 --module esnext --moduleResolution bundler --types node (Get-ChildItem $src -Filter *.ts).FullName
node --import tsx --test "$src/history.test.ts"
node --import tsx "$src/edits.ts" "$review/pattern-ui03/garden.zaojing" "$out/scenes"
python -B "$src/review.py" "$review/stream/turbo" surface3 "$out/return-surface" --source surface --title "材质试画 · SD-Turbo" --start 24 --cut 24 --keep
python -B "$src/review.py" "$review/stream/turbo" block2 "$out/return-block" --title "白模试画 · SD-Turbo" --start 24 --cut 24
python -B "$src/review.py" "$review/neural" predictions "$out/return-network" --title "白模试色 · 逐像素网络" --start 24 --cut 24
if (Test-Path "$review/NeuralStream-1213/house1/report.json") {
  python -B "$src/review.py" "$review/stream/turbo" blockStill "$out/stream-still" --series "$review/NeuralStream-1213/house1" --title "独立模型 · 白模单帧"
}
python -B "$src/review.py" "$out/scenes" main "$out/case-main" --synthetic --title "几何原位 · 人工噪声" --keep
foreach ($variant in 'mirror','large','small') {
  python -B "$src/review.py" "$out/scenes" $variant "$out/case-$variant" --synthetic --no-video
}
python -B "$src/verify.py" "$out"
node "$src/replay.mjs" "$out"
```

[review.py](review.py) 可单独处理其他 [reference@1](../../tests/sequence.mjs) 捕获。参数依次为捕获根目录、候选帧目录名或绝对路径、未创建的输出目录。每帧候选为 0000.png 或 0000.jpg。传 --series 时第二参数改用逐帧目录里的平面名，另核对 report.json 帧摘要。--start 指评分起始偏移，--cut 后给显式切镜源帧号。--keep 保留无损处理帧、直接叠帧和 reason.png。以时间间隔中位数或 --fps 编码恒定帧率，不插帧。变帧率素材请先拆成等间隔序列，时间戳仍用于缺帧判断。

[verify.py](verify.py) 针对上面这批固定测试验证总帧数、视频时长、历史失效和误差，生成 verify.json 和本机回放页。浏览器路径可设 ZAOJING_BROWSER。7 组单测的最终记录见 unit-tests.txt。

### 回放检查

初次浏览器跳转加播放的记录在 playback.json，含跳转解码，出现了丢帧。各视频 replay.log 是 FFmpeg 的原速解码日志。首次缓存复放记录 cached-playback.json 使用 img.decode，4 段 6 fps 实景没有超过一个帧间隔的绘制，24 fps 合成片有 12 帧超时，散布在第 9 至 136 帧。

[replay.mjs](replay.mjs) 改为显式持有解码后的 ImageBitmap，预热软件画布后按作品帧率播放。整批复跑会写 bitmap-playback.json。此次只对有超时的合成片执行了 `node "$src/replay.mjs" "$out" case-main`，记录见 bitmap-case-main.json。144 帧用时 6.002 秒，0 帧超时。late 指绘制调用比目标时刻晚了一个帧间隔以上，不能据此推断显示器扫描或端到端实时能力。每次复放生成独立 cache 目录，逐帧无损解码会额外用到数百 MB。
