# 造境 · 近景与回看（CPU 离线实验）

[四段原速对照，可切换同一帧](file:///C:/Users/26349/Documents/ZaojingReview/DetailRestore-1213/review/index.html) · [穿门视频](file:///C:/Users/26349/Documents/ZaojingReview/DetailRestore-1213/review/house/compare.mp4) · [第 34 帧](file:///C:/Users/26349/Documents/ZaojingReview/DetailRestore-1213/review/house/34.png) · [第 36 帧来源](file:///C:/Users/26349/Documents/ZaojingReview/DetailRestore-1213/review/house/36-source.png) · [可编辑工程](file:///C:/Users/26349/Documents/ZaojingReview/DetailRestore-1213/shots/test-built.zaojing)

建议在独立预览里保留原版、白模试色、已知材质重打光三个选择，默认显示原版。有中性光材质稿时优先试第三项。只有白模时可以估出凹凸、窗格和明暗，但不能可靠得知哪一扇灯开着。四个场景都关闭额外程序颗粒后得分更好。

实现限于本目录，主界面与服务均未接线。所有实验输出在 `C:/Users/26349/Documents/ZaojingReview/DetailRestore-1213`，下文简记为 R。素材与权重只在本机使用。两套训练权重、临时文件、视频和浏览器缓存合计约 1.2 GB。所有计时与画质均为本机实测，未使用 GPU 推理或扩散模型。

## 给接入方

在本目录开独立 Python 进程，最小离线调用如下。工作台可异步传入一个静态镜头的采样目录和一份**新**的输出目录。传 `--first` 时只给当前镜头第一张对齐的彩色图。省略它即可完全关闭参考和颜色记忆。

```powershell
$review = Join-Path $env:USERPROFILE 'Documents/ZaojingReview'
$r = Join-Path $review 'DetailRestore-1213'
$job = Join-Path $r ([guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $job | Out-Null
$env:TEMP = $env:TMP = $job
$env:MAP_DIST = "$job/dist"
$env:CUDA_VISIBLE_DEVICES = '-1'
$env:PYTHONUTF8 = '1'
$env:PYTHONDONTWRITEBYTECODE = '1'
$src = "$review/stream/turbo"
$key = "$src/frames/0024/beauty.png"
python -B detail.py $src "$r/net3/paint.npz" "$job/plain" --start 24
python -B detail.py $src "$r/net3/paint.npz" "$job/colour" --start 24 --first $key
python -B detail.py $src "$r/material-net/paint.npz" "$job/known" --start 24 --first $key --material
```

按原采样号读取输出 `0025.png` 和 `0025-reference.png`。后者是首帧直接重投的混合权重，0 黑、255 白。黑区的神经估色仍会受到首帧拟合色调影响。材质版的黑区仍用同帧工程贴图。不要把黑区当作完全凭空生成的像素，也不要把参考权重当作置信度。输入首张直接显示给定图。`run.json` 记录帧号、时刻、权重摘要和延迟。命令接受 `--end` 作为不含终点的索引。每次调用仅处理一段连续镜头。

常驻进程可直接用 [detail.py](detail.py)。将下列代码放在一个工作线程，每个预览窗各持一份实例。组件接受一个可替换的预测函数，输入为由 [geometry.py](geometry.py) 构造的 float32 特征，返回浮点 RGB 和颗粒强度。调用者把原图与候选放到分开的画布。

```python
from detail import Detail, Paint, read, rgb

preview = Detail(Paint(weights))
for i in range(start, end):
    frame = read(folder, i, material=use_material)
    colour = rgb(reference) if i == start and reference else None
    image, copied = preview.step(frame, i, (world_id, display_revision), keys, first=colour)
    show_preview(image, copied)
preview.reset()
```

- 采集遵循 [reference@1](../../tests/sequence.ts) 及 [SurfaceFrame](../../sdk/preview.ts)。左上原点，同尺寸 RGB8，右手米制，Y 向上，镜头看向局部负 Z。`depth.png` 和 `id.png` 都按 RGB24 低字节在 R 解包。深度为相机轴向毫米，转成米后反投影。0 为背景，1 为地形，2 为全局水，其余按 `sequence.json` 的 keys 找回身份。相机空间法线按 RGB8 映射至 −1 到 1。相机矩阵为 WebGL 列主序，支持常规透视和正交视锥。只实测了透视。`block.png` 为真实工作台白模，含中性照明、道路和地表的区分类色。额外 `surface.png` 是中性光下工程材质稿，包含实际贴图与灯色。
- 同一批里的键表、分辨率、相机裁切和工程版本须一致。换窗、切镜、重排键表、跳帧、切模式、换项目、改天气或任何提案预览、放弃、采用、撤销和重做都要通知。用不同的 display_revision 或 `cut=True`，尤其提案尚未写入时不能只用 Session.revision。帧号不连续、尺寸、键表、scope 变化自动清空。重新提供首帧须开新段。调用端拒绝上一版迟到的响应，可复用 PreviewStream。只有 JPEG 的旧通道还缺几何数据。
- 生成结果不能写回几何、选区、碰撞、相机、导航、材质或工程文件。测试只在隔离副本走 Session.propose、展示预览、模拟确认或放弃与撤销。保存的是已确认世界，用户实际创作仍由用户决定是否批准。临时服务只在采样时监听 `127.0.0.1:48238`，用完关闭。

## 看结果

每格 512 × 288，四段相机原速均为 6 帧/秒，不插帧。穿门 24–71 共 48 帧，林道、拱廊各 16 帧，背面穿行 20 帧。统一丢弃给定的首帧和同机位的末帧，剩余 92 帧、46 对回看。原版成景只在评测与制作对照视频时按帧读取。白模版和材质版分别与相同输入的 [stream v4](../stream/README.md) 做对照，前三段旧模型结果与留存 PNG 逐像素相同。新片用同一权重重跑旧模型。所有下表分数保留两位或三位小数。

| 片段 | 白模加首帧误差，旧 → 新 | 白模回看误差，旧 → 新 | 材质加首帧误差，旧 → 新 | 材质回看误差，旧 → 新 | 首帧直接混合权重均值 |
|---|---:|---:|---:|---:|---:|
| 穿门 | 24.97 → 13.63 | 5.51 → 2.43 | 19.53 → 9.61 | 7.37 → 2.27 | 15.9% |
| 拱廊 | 24.75 → 10.92 | 8.32 → 0.00 | 17.44 → 10.50 | 7.09 → 0.00 | 57.1% |
| 林道 | 26.25 → 13.82 | 9.35 → 5.55 | 15.47 → 10.47 | 6.92 → 4.37 | 39.5% |
| 背面穿行 | 35.14 → 14.32 | 4.07 → 0.00 | 23.58 → 8.36 | 4.29 → 0.00 | 21.8% |

| 片段 | 近景 MAE | 亮度 SSIM ↑ | 相邻变化误差 | 遮挡后再显露 MAE | 高频误差 |
|---|---:|---:|---:|---:|---:|
| 穿门 | 12.01 / 7.97 | .695 / .798 | 6.99 / 5.45 | 17.65 / 14.77 | 5.54 / 4.33 |
| 拱廊 | 6.00 / 5.65 | .831 / .851 | 2.87 / 2.68 | 8.34 / 7.26 | 2.38 / 2.18 |
| 林道 | 13.29 / 9.38 | .675 / .768 | 8.25 / 7.22 | 14.49 / 11.81 | 8.00 / 6.48 |
| 背面穿行 | 14.61 / 8.46 | .727 / .913 | 7.32 / 4.43 | 6.74 / 5.60 | 4.32 / 2.68 |

每格按新白模版 / 新材质版排列，均使用首帧。MAE 是 8 位 RGB 平均绝对误差。近景为轴向深度 0–10 米、ID 非零。沿用 [独立评分](../../tools/learn_preview.py) 的同机位检查、亮度 SSIM 与相邻重投影残差。回看扣除成景本身的变化。再显露统计前一帧被另一更近 ID 挡住、同机位往程也可见的区域，四段分别为 32,542、23,313、76,556、29,059 个像素次。与旧脚本逐点数量的微小差异来自毫米转米用 float32 乘法。高频误差取亮度减 5 × 5、σ=1.1 的高斯低通后，与成景同项的绝对差。原始材质稿的高频误差在四段均比新材质版低，不能以整体颜色分数宣称纹理更可信。拱廊、背面穿行两段近似静止，回看为零只说明相同输入给出相同输出。

### 关闭不同输入的实验

同一套冻结白模权重，未用首帧时每帧独立计算。训练时随机整组置零，关闭法线或深度会同时关闭依赖二者的平面跨度。表中均为 MAE。只校色、只直接投影是两种独立首帧实验。完整白模版同时启用二者。关闭 ID 对穿门反而有小幅改善，拱廊无参考时比旧版白模单帧的 40.07 更差。

| 片段 | 旧单帧 | 仅白模 | 去法线 | 去深度 | 去 ID | 全几何无参考 | 只校色 | 只直接投影 | 完整白模版 | 加程序颗粒 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 穿门 | 28.76 | 22.94 | 21.59 | 23.17 | 19.20 | 19.87 | 14.98 | 17.68 | 13.63 | 13.89 |
| 拱廊 | 40.07 | 42.57 | 40.99 | 43.65 | 42.39 | 42.54 | 14.60 | 18.05 | 10.92 | 10.99 |
| 林道 | 29.97 | 27.80 | 26.23 | 25.06 | 25.93 | 24.70 | 16.60 | 18.29 | 13.82 | 14.31 |
| 背面穿行 | 44.65 | 33.83 | 28.84 | 29.63 | 26.12 | 25.96 | 17.23 | 20.86 | 14.32 | 14.55 |

[完整 CSV](file:///C:/Users/26349/Documents/ZaojingReview/DetailRestore-1213/scores.csv) 中 single、old、oldKey 是旧单帧、旧时序、旧时序加首帧。net、synthesis、colour、direct、clean、hq 为新几何网络、加颗粒、只校色、只重投、两者合用、两者合用再加颗粒。surface、surfaceKey、asset 为普通材质稿、旧材质时序加首帧、新材质版加首帧。`hq` 是试验名。最终采用 `clean`，输出在 `final/`。falseDetail 是预测高频绝对值超过 14 且成景低于 4 的像素比例，作为检查线索。林道的白模版有 1.93%，材质版有 1.29%，旧白模版仅 0.06% 但严重模糊。各项逐帧值、回看配对、窗区坐标和采样统计见 `final/<片段>/scores.json`。

### 失败、修复和证据边界

- 第 34 帧门后两个窗区的直接投影权重最大值都为 0。两窗旧白模误差为 64.97、65.07，无参考几何网络为 21.86、22.95，加首帧校色后为 14.56、14.58。窗格轮廓来自真实几何，暖色和明暗来自网络估计与校色。地面由 20.04 降到 4.56，亮度标准差却只有 2.1，原版为 4.1。材质版分别为 5.22、4.47 和 1.71，保留了工程贴图。该帧地面纹理、木纹、砖缝与实际灯位不能计为白模生成能力。
- 第 36 帧靠左的熄灯窗，旧白模误差 15.22，新白模误差反而为 66.74，无参考达 81.54。材质版为 4.80，开关来自已知素材。`checks/dark-9.png` 复核新工程关灯。按当时的渲染器，修改 glow 还改变了部分随机生成结构，机位 9 有 2,779 个深度像素变化，不能把全图差异都归于照明。
- `walk34.png` 是第一次几何估色，跨越整片地面的色带来自过长的平面扫描。改成 0.95 米内衰减，`v3walk34.png` 为修改后。`bench/house/0046.png` 为首帧草地被拉长的失败版。`gate/arch/0007.png` 为天空露出拱门轮廓的失败版。表面投影后引入面积缩小拒绝，天空改用旋转、边缘渐隐和仰角平均色。`final/house/0046.png`、`final/arch/0007.png` 仍有远景色差和缺云。上轮扩散输出封死门洞的截图在 R 同级 `NeuralReturn-1213/recheck.jpg`，本轮未启动扩散模型。
- 换柱和关灯走真实 SDK 的副本。`checks/swap-0.png` 中换位改变成景 40,556 像素，而无参考网络改变 82,636 像素，不能用输出差分当选区。重开撤销版本，两个机位各图层与预测变化均为 0。已有林道副本的确认、放弃、撤销、重做、重开和源文件摘要见 `edits/audit.json`。`checks/tests.json` 含历史失效、不同物件和同物件遮挡、镜像、去掉后续成景及所有材质稿后的物理隔离测试。对四段转折帧将输入、法线、相机一起水平反射，输出翻回的 MAE 依次为 1.19、0.51、4.07、2.62。首帧抽样和离散边缘有方向差异。
- 操作使用独立 SDK 会话和暂停的真实视口，确认动作由测试脚本在副本中模拟。拱廊、林道与穿门复用先前只读捕获，新增工程从空白创建。新训练屋有一张镜头竖直朝上只拍到了天花板，保留在 `shots/learn/frames/0000`。旧穿门与训练环绕来自同一作品，且各段均曾用于人工调参。只验证了这些场景，不能推断任意题材。对齐错误、风动、亚像素叶片、反射、材质变化和受光变化仍可导致误贴。此次排查的是已经落盘的表面及 CPU 推理结果，使用深度、ID、法线、相邻帧和每像素混合权重，未取得 GPU 事件或 RenderDoc 像素历史。

## 实现和代价

白模网络 40→64→40→4，共 5,388 参数。两个 ReLU 隐层输出 RGB 和局部纹理强度。输入为白模颜色、多个尺度的局部亮度、法线、投影尺度、深度、物件边界和通用地面分类。利用当前像素与邻点的切平面高差估计局部跨度，平面断开容差为 3 毫米加一步距离的 0.9%。不输入场景名、资产名、帧号、具体物件编号或绝对位置。材质版额外输入材质 RGB 和 7 × 7 均值，46→64→40→4 共 5,772 参数，预测相对原材质的颜色修正。`--grain 1` 依据网络估计的局部高频强度，在世界坐标按每米 2.5、8、24、72 个采样格做三平面噪声，纯程序合成，无原贴图，默认关闭。

训练只用只读 `stream/turbo` 的 0–23 帧和 `shots/learn` 独立训练屋 14 个机位，共 418,000 个样本。每份模型训练 4,200 步，Adam，平滑绝对值损失，种子 9283。`net3/train.json`、`material-net/train.json` 含输入摘要、抽样和训练记录。`net3/paint.npz` 重训 SHA-256 一致，`f43ad388bffeab0c3b72a2105ac9fbbfbc6f19e73ecf3a81f77d57297ad93a1e`。`material-net/paint.npz` 为 `46fc71e50fdc15ec802476ecd7250e6352ebc0fd9dbfc709eba6ae00fed99586`。

借鉴 [World-Consistent Vid2Vid 的几何引导图](https://nvlabs.github.io/wc-vid2vid/)、[GEN3C 的三维缓存](https://openaccess.thecvf.com/content/CVPR2025/papers/Ren_GEN3C_3D-Informed_World-Consistent_Video_Generation_with_Precise_Camera_Control_CVPR_2025_paper.pdf) 和 [Epic 的历史复用](https://dev.epicgames.com/documentation/en-us/unreal-engine/temporal-super-resolution-in-unreal-engine)。参考 [EdenLive 仓库](https://github.com/VAST-AI-Research/EdenLive) 分离状态和外观。只采用设计思路。与 [上一帧重投影](../reprojection/README.md) 不同，这里固定一张首帧及每物件最多 32 个径向基函数中心，通过岭回归拟合色差，后续帧从不写回。每个双线性采样点单独检查编号、切平面距离和法线方向。法线点积须超过 .87，平面容差为 2 毫米加源像素宽度的 16%，轴向差最多 2 毫米加四个像素宽度。有效权重从 .30 到 .92 渐增，源面积与当前面积之比从 .12 到 .47 渐增，低于起点拒绝。均为可复测的工程取值。无光流、无动画物件速度、无未来信息，也不保留整段图像历史。

Windows，Ryzen 9 8945HX，Python 3.14.2，NumPy 2.4.4，OpenCV 4.13，OpenCL 关闭，BLAS 与 OpenCV 单线程。首张含校色建表且直接返回参考。P50/P95 为其后 step 调用，单位毫秒。吞吐率为整段帧数除以命令内部墙钟时间，含模型加载、读盘、解码、预测、写 PNG 与来源图，不含进程启动、绘制、浏览器传输和显示。两批运行时主机并发负载差别大，观察到 CPU 100%，不是受控的模型速度比较。

| 片段 | 白模首张 / P50 / P95 | 白模帧/秒 | 材质首张 / P50 / P95 | 材质帧/秒 |
|---|---|---:|---|---:|
| 穿门 | 192 / 268 / 321 | 3.42 | 378 / 901 / 1686 | 0.90 |
| 拱廊 | 189 / 293 / 350 | 3.12 | 473 / 812 / 1451 | 1.06 |
| 林道 | 188 / 253 / 323 | 3.41 | 1448 / 2122 / 2924 | 0.42 |
| 背面穿行 | 176 / 262 / 330 | 3.50 | 3368 / 1051 / 2092 | 0.48 |

`review/verify.json` 记录 FFprobe 校验，分别 48、16、16、20 帧。初次 `watch/bitmap-playback.json` 穿门有 1 帧迟到，缓存复播 `watch/bitmap-house.json` 为 0。加入同帧切换后，在 Chrome 软件解码至内存再按作品帧率播放，`review/bitmap-playback.json` 四段共 100 帧，无一次绘制比目标时间晚超过一帧。`review/toggle.json` 与 `toggle.png` 验证六档切换和收起均停在第 34 帧。回放结果不代表实时生成速度。

## 完整复测

沿用首段 PowerShell 的环境变量，从本目录执行。已有 Node 24、tsx、esbuild、playwright-core、Chrome、FFmpeg、FFprobe、Python、NumPy、OpenCV、Pillow 和微软雅黑。可设 REVIEW_FONT、ZAOJING_BROWSER。建议基准复测直接使用 R 下的现有 shots，避免其他人更新渲染器后得到不同的灯光与几何。若要从空白重新采样，将下方两行注释取消。新采样要保留所有 14 个训练机位与 20 个测试机位。R 内既有输出不覆盖。

```powershell
$shots = "$r/shots"
# $shots = "$job/shots"
# node capture.mjs $shots
$study = "$job/study"
New-Item -ItemType Directory -Path $study | Out-Null
node --import tsx ../reprojection/edits.ts "$review/pattern-ui03/garden.zaojing" "$study/edits"
python -B train.py $src "$shots/learn" "$study/net3"
python -B train.py $src "$shots/learn" "$study/material-net" --material
python -B ablation.py $review $shots "$study/net3/paint.npz" "$study/ablation"
foreach ($entry in @(@('house',$src,24),@('arch',"$review/NeuralStream-1213/arch-input",0),@('garden',"$review/NeuralStream-1213/garden-input",0),@('reverse',"$shots/test",0))) {
  $name,$take,$start = $entry
  $first = Join-Path $take ("frames/{0:D4}/beauty.png" -f $start)
  python -B detail.py $take "$study/net3/paint.npz" "$study/final/$name" --start $start --first $first
  python -B detail.py $take "$study/net3/paint.npz" "$study/hq/$name" --start $start --first $first --grain 1
  python -B detail.py $take "$study/material-net/paint.npz" "$study/asset/$name" --start $start --first $first --material
}
python -B score.py $review $shots $study
python -B checks.py $study $shots "$study/checks" $review
python -B review.py $review $shots $study "$study/review"
node ../reprojection/replay.mjs "$study/review"
```

[studio.js](studio.js) 和 [capture.mjs](capture.mjs) 负责创建测试副本、独立浏览器与采样。[train.py](train.py) 只拟合训练帧。[ablation.py](ablation.py) 做独立消融。[score.py](score.py) 只在预测结束后算分。[review.py](review.py) 生成本地页面和并排片段。[checks.py](checks.py) 做断言和编辑复核。模型与片段在独立目录，迁移时同时带上两个 npz 与所需的采样包。
