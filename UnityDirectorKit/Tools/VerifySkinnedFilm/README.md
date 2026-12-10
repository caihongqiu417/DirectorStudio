# Einar 蒙皮动作的 HDRP 路径追踪

这份独立 Windows Player 实验回答一个问题。骨骼带动衣服、靴子和机械臂后，摄像机能否用路径追踪拍到当前时刻的真实轮廓，并在倒带后重拍？片段涵盖从架势、抬腿、伸腿到收腿的完整动作。角色位于固定相机前，画幅 512 × 384，每个作品帧保持姿态并累积 16 次采样。片段以 24 fps 播放。[原速 MP4](../../Examples/Verification/SkinnedFilm/Einar-Sweep.mp4) · [三个时刻的实拍](../../Examples/Verification/SkinnedFilm/Einar-poses.jpg) · [真实轮廓对照](../../Examples/Verification/SkinnedFilm/Einar-masks.png)

| 核查内容 | 本机测量 |
| --- | --- |
| 动作来源 | FBX 中的 `Sweep` 是从 Quaternius 的 `Kick` 重定向到 Einar 的动作，源长 1.0833 秒。在第 0 至 26 帧各拍一次，包含结尾姿态，视频长 1.125 秒。 |
| 身体真的动了 | 演员根平移变化为 0 米。逐帧测量 187 个在画面的蒙皮组件、631,277 个网格顶点，顶点相对首姿态的最大位移 2.345 米，各帧均方根位移的峰值为 0.460 米。 |
| 光追确实画到了动作 | 同机位拍一张演员隐藏的底图。RGB8 任一通道差超过 12 即计入演员轮廓。第 8 帧与首帧的轮廓变动 16,536 像素，交并比为 0.285。全段演员轮廓离最近画边至少 35 像素。 |
| 蒙皮与真实三角形一致 | 第 0、13、26 帧另将各部件当帧变形三角形冻成普通网格，用相同材质独立重拍。原生蒙皮与冻姿轮廓交并比分别为 0.99987、0.99981、1.00000。 |
| 倒带重拍 | 回到第 0 帧与首拍相比，最大 RGB8 通道差为 0，最大顶点差约 0.00000085 米。使用固定随机种子与零快门跨度。三个独立 Player 进程所得 27 张原始 PNG 哈希逐张相同。 |
| 本机出帧速度 | RTX 5070 Ti Laptop，Unity 6000.2.6f2、HDRP 17.2.0、Windows D3D12。三次 27 帧分别用时 8.67、9.90、10.81 秒，合 3.11、2.73、2.50 帧/秒。含 CPU 姿态测量、图像读回和逐张写 PNG，未计首次编译、进程启动和 MP4 编码。[三次计时和逐帧哈希](../../Examples/Verification/SkinnedFilm/repeats.json) |

渲染每个作品帧时使用原生 `SkinnedMeshRenderer` 并选择 `DynamicGeometry`。独立检查冻结网格的三帧才切换绘制器。程序从相机回调读取 HDRP 17.2 的实际累积计数，所有原生帧及对照帧均从 1 走到 16。这项实验使用固定摄影棚、两盏灯和不透明 HDRP/Lit；头发透射、眼球、布料模拟、发丝噪声、运动模糊、角色接触及多人吞吐量仍需另测。现有 0.2.1 客户端使用 Built-in。[逐帧回执](../../Examples/Verification/SkinnedFilm/skin.json) · [像素统计](../../Examples/Verification/SkinnedFilm/skin-pixels.json) · [Unity HDRP 17.2 路径追踪限制](https://docs.unity3d.com/Packages/com.unity.render-pipelines.high-definition@17.2/manual/path-tracing-limitations.html)

## 角色、动作及材质

**Einar Rig (CC-BY) Blender Foundation | studio.blender.org**。角色来自 Blender Studio 的《Charge》，原作者指定采用 CC BY 4.0。项目沿用公开包中已适配的身体、服装、机械臂、骨架与贴图。角色材质由包内 56 种 Unity Standard 材质转换到不透明 HDRP/Lit，保留底色、金属度、平滑度、法线强度及已有纹理。16 种材质绑定底色贴图，40 种绑定法线贴图，二者可重复使用同一张图。Quaternius 的 Universal Animation Library 以 CC0 发布。[Blender Studio 原角色](https://studio.blender.org/characters/einar/v1/) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) · [Quaternius 动作库](https://quaternius.com/packs/universalanimationlibrary.html) · [原资产及本次转换署名](../../Examples/Verification/SkinnedFilm/ATTRIBUTION.txt)

## 复测

在 Windows 上安装 Unity 6000.2.6f2 Windows 构建支持，准备可使用 D3D12 DXR 的显卡，安装 Python 的 NumPy、SciPy、Pillow，将 FFmpeg 放入 PATH。从包含真实 Git LFS 模型和贴图的 `UnityDirectorKit` 目录执行以下命令。脚本可接着使用已有球体实验的临时宿主及包缓存；从空目录启动会先构建基础 HDRP 配置。

```powershell
python Tools/VerifySkinnedFilm/verify.py --host <专用临时宿主> --editor <Unity.exe>
```

再次运行同一个 Player 时传 `--skip-build`。需要让窗口在独立 Windows 桌面运行时安装 pywin32 并传 `--private-desktop`。所有帧、对照和统计写到临时宿主的 `Out/SkinPlayer/Evidence`。拍摄代码设置演员、材质和光照，按作品时刻求值、取样和读回。像素检验脚本可在该目录的原始 PNG 上单独重跑。[材质、灯和镜头](SkinBuild.cs.txt) · [蒙皮和相机逐帧求值](SkinProbe.cs.txt) · [轮廓、像素和编码](measure.py) · [基础光照实验](../VerifyFilmLighting/README.md)
