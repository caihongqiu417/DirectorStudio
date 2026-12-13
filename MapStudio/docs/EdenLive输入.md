# 给 EdenLive 准备白模片段

交付目录 `ZaojingReview/eden/eden-input.zip` 可直接解压给 EdenLive 的录制数据加载器。**这是模型输入。** 彩色首帧来自造境的完整成景视口，29.875 秒视频来自同一工程的白模视口。本机没有运行 EdenLive 权重，没有上传工程和素材，也没有测得该模型的交互延迟或输出画质。造境本地逐像素网络的实测另见 [视频模型实测](视频模型实测.md)。

## 解压后如何使用

[官方样例](https://github.com/VAST-AI-Research/EdenLive/tree/main/examples/samples)、[5B 配置](https://github.com/VAST-AI-Research/EdenLive/blob/main/edenlive/configs/wan22_5b_720p_few_step.yaml) 和 [录制加载器](https://github.com/VAST-AI-Research/EdenLive/blob/main/edenlive/data/recording_manifest.py) 的约定如下。压缩包内只有这六个文件。

| 文件 | 内容和用途 |
| --- | --- |
| `manifest.csv` | 列名为 `id,prompt,proxy_video,first_frame`。路径相对于解压根目录，`first_frame` 指向彩色 `cover.png`。 |
| `autumn-passage/recording.mp4` | 1280 × 704、24 fps 恒定帧率、H.264、yuv420p，只有视频轨。 |
| `autumn-passage/cover.png` | 与代理第一帧共享相机和模拟时间的彩色参考图，1280 × 704。 |
| `autumn-passage/first-frame.png` | 压缩前的白模第一帧，用于核对机位。 |
| `autumn-passage/prompts.json` | `durationMs`、统一外观提示 `staticPrompt` 和八条按区间生效的 `dynamicPrompts`。 |
| `autumn-passage/prompts.txt` | 供人复核的提示与时间表。修改输入请改配方后重导。 |

在已按 [EdenLive 官方说明](https://github.com/VAST-AI-Research/EdenLive#your-own-data) 配好依赖和权重的机器上，从 EdenLive 仓库根目录运行。以下将压缩包解到一个新的 `/data/eden` 目录。保持包内的目录层级，加载器根据 `proxy_video` 的父目录查找固定文件名。

```sh
unzip eden-input.zip -d /data/eden
python -m edenlive.scripts.infer \
  --config edenlive/configs/wan22_5b_720p_few_step.yaml \
  data.dataset.params.path=/data/eden/manifest.csv \
  data.dataset.params.root=/data/eden
```

也可以在装有 EdenLive 和其 Python 依赖的主机上先只运行官方加载器。以下断言对应本次交付片段，不需要加载模型权重。

```python
from edenlive.data.recording_manifest import RecordingManifestDataset

source = RecordingManifestDataset(
    path="/data/eden/manifest.csv", root="/data/eden",
    width=1280, height=704, fps=24, max_frames=None,
    text_mode="chunk", dynamic=True, chunk_size=3,
)
record = source[0]
assert record["metadata"]["input"]["num_frames"] == 717
assert tuple(record["conditions"]["video_context"].shape) == (3, 180, 704, 1280)
assert tuple(record["conditions"]["image"].shape) == (3, 704, 1280)
assert len(record["conditions"]["chunk_prompts"]) == 60
```

这是离线片段入口。[原生实时服务](https://github.com/VAST-AI-Research/EdenLive/blob/main/realtime/README.md#system-requirements) 另需相应的 Linux、CUDA 和显存环境。生成结果要作为独立预览复看，不应回写几何、碰撞、对象编号或相机。

## 在其他作品中重拍

使用造境源码工程和已启动的本地编辑器，确保 `/sequence.html` 可用。需要 Node.js 22.16 或更新版本、项目开发依赖、Chrome 或 Edge，以及 PATH 上可用的 FFmpeg、ffprobe 和 libx264 编码器。可通过 `ZAOJING_BROWSER` 指定浏览器路径。SDK 精简包不含视口和录制脚本。

```powershell
# 在 MapStudio 下运行，输出目录须尚不存在
$dir = Join-Path $env:USERPROFILE 'Documents\ZaojingReview'
$env:MAP_URL = 'http://127.0.0.1:47960'
node tools/eden.mjs "$dir\autumn\mountain.zaojing" "$dir\autumn\tour.json" "$dir\eden\recipe.json" "$dir\eden-replay"
node tools/eden-check.mjs "$dir\eden-replay" "$dir\autumn\tour.json" "$dir\autumn\mountain.zaojing"
node --test tests/eden.mjs
```

更换前三个输入即可重拍。轨迹的 `fps` 为每秒帧数，`trajectory[]` 每项给递增的 `time`（秒）和透视 `view`。其中 `eye` 与 `target` 都是世界坐标三元组（米），`fov` 为垂直视场角（度），`aspect` 是宽高比。导出器按时间线性插值相机位置、目标点和视角，基于原取景中心裁切到目标宽高比，直接以对应投影重新渲染。它不会插值视频像素。输入有剪辑跳切时应分段导出。

配方是独立 JSON。示例采用 3 秒上限，最后一个完整区间结束在 2.875 秒。动态时间从片段开头起算，单位为毫秒，包含起点、不含终点。不要将本次秋景提示套给另一座关卡。

```json
{
  "id": "bridge-01",
  "start": 2,
  "seconds": 3,
  "staticPrompt": "A continuous eye-level walk on a stone bridge in morning fog.",
  "dynamicPrompts": [
    {"startMs": 0, "endMs": 1375, "text": "Walk toward the parapet."},
    {"startMs": 1375, "endMs": 2875, "text": "Look down at the river."}
  ]
}
```

`start` 是源轨迹中的开始时间，`seconds` 是时长上限，单位都为秒。此配置的第一个潜变量解出一帧，后续每个解出四帧，每组用三个潜变量。导出器保留上限内的所有完整组，因此帧数为 `12 × 组数 − 3`。首组 375 毫秒，之后每组 500 毫秒。这个取整规则用于这里的 5B 配置。若提示跨组重叠，官方加载器会在同一组中拼接命中的提示，可以通过对齐边界避免。

## 秋季作品的本机验证

`autumn/mountain.zaojing` 配 `autumn/tour.json`，源轨迹 30 fps、31 秒。本次从第 0 秒起取最多 30 秒。路径经过石路、上台阶、穿前门、右看桌凳、穿后门、转身约 180° 后原路穿屋返回。中心裁切相当于从 1280 × 720 上下各裁 8 像素。白模保留几何阴影和道路分色，省略成景中的密草等装饰。首帧能提供风格参考，遮挡后再出现的细节能否恢复仍须用推理结果验证。

- 导出调用 `renderAt` 得到 717 张无损白模 PNG 和一张彩色参考。视口采集约 50.81 秒，编码和打包约 17.86 秒。这两项都不衡量实时推理性能。
- [核验脚本](../tools/eden-check.mjs) 校验工程、轨迹和包内六个文件的 SHA-256，根据原轨迹和配方逐个重算相机，并核对包内白模首帧和第 0 张 PNG 一致。ZIP 共 32,942,605 字节，SHA-256 为 `5b93aae36de027a5ca206cf409c2d0b94b91d6b68159dde954db525c073496ef`。
- FFprobe 解出 717 帧，取最近时间戳无跳帧或重复选帧。按官方采样公式取第 0、4、8 直至第 716 帧，计 180 帧。60 组每组恰好命中一条动态提示。独立脚本按官方逻辑检查格式和时序，本机未执行上面的官方 Python 加载器。
- FFmpeg 解码首尾及八个提示区间的中点，与对应白模 PNG 比较。十个样本逐帧 RGB 平均绝对误差在 1.02 到 1.93 之间（8 位，0–255）。这反映代理视频的编码误差。
- 本地目录额外保留 `recipe.json`、`capture.json`、`cameras.json`、`validation.json` 和 `frames/`。它们用于追溯、复核与再次录制，不随输入 ZIP 分发。
