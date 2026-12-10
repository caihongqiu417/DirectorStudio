# Windows 工作台内的 MP4 合成

`DirectorMovieEncoder.EncodeAsync` 接收录好的帧目录、输出文件名、作品帧率和取消标记。它会按数字帧号排序 `.jpg`、`.jpeg` 和 `.png`，检查缺号和重复号。在工作线程逐帧读取，整条片不用一起载入内存。设置 `IProgress<float>` 可在工作台显示进度。系统编码器允许的尺寸和格式会在创建流时校验。当前输入为偶数宽高，输出为渐进式 8 位 H.264、无声 MP4。

`DirectorWindowsMovie.cpp` 中，`Movie::Image` 通过 Windows Imaging Component 解出 JPEG 和 PNG。`Movie::ToNV12` 保持首行为画面顶端，将 BGRA 转为 BT.709 的 Y 平面和 2×2 共用的 UV。`Movie::Open` 选择系统注册的 H.264 Sink Writer，设置高档次编码、允许调用硬件，并让系统决定可用的编码器及合适的级别。成片可由普通 Windows 媒体播放器打开。这里未强制指定某款显卡或某个厂商 MFT。[微软 WIC 解码接口](https://learn.microsoft.com/en-us/windows/win32/api/wincodec/nf-wincodec-iwicimagingfactory-createdecoderfromfilename) · [视频行序](https://learn.microsoft.com/en-us/windows/win32/medfound/image-stride) · [H.264 编码器](https://learn.microsoft.com/en-us/windows/win32/medfound/h-264-video-encoder)

`Movie::Write` 使用帧号计算首尾的 100 纳秒时间，按两者之差写每帧时长。`CloseDirectorMovie` 在发布前写完 MP4 尾部索引，取消或出错时释放会话。C# 将导出先写入目标文件夹中的独立临时文件，成功原子替换目标。取消、坏图、画幅中途改变时，原来的成片和帧序列仍可用。取消在两个同步编码调用之间检查，已经交给系统的单帧或收尾操作会先返回。[微软 Sink Writer 示例](https://learn.microsoft.com/en-us/windows/win32/medfound/tutorial--using-the-sink-writer-to-encode-video)

## 构建与验证

在 `UnityDirectorKit` 根目录运行 `python Tools/WindowsMovie/build.py`。需要 Visual Studio 的 x64 C++ Build Tools 与 Windows SDK。脚本用 `/MT` 静态链接 C++ 运行库，生成 UPM 中的 `Runtime/Plugins/x86_64/DirectorWindowsMovie.dll`。玩家使用随客户端分发的 DLL 和 Windows 媒体组件，无需安装这些开发工具。

用 `python Tools/VerifyWindowsMovie/verify.py --workspace C:/DirectorMovieQA --unity D:/ProgramFiles/Unity6.2/Editor/Unity.exe --film <已有排演的JPG目录>` 验证。检查器重新构建一个 Windows 宿主，由实际 Player 调用异步接口，覆盖取消、保存、目录缺帧和图像尺寸改变。检查器再用 ffprobe/ffmpeg 解码逐个核对颜色、方向、活动标记及时间。这两个程序仅作为研发测量工具。
