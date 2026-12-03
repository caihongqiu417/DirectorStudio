# 可编辑作品包

在项目属性的「作品文件」中填写作品说明与来源，可附 UTF-8 文本，然后点击「打包可编辑作品」。接收方在同版本 Windows 客户端点击「打开作品包」。每次打开都会在用户文档的「导演片场／打开的作品」中建立独立目录。保存接收方的改编后，仍能从同一作品包重新开始。

扩展名为 `.directorpack` 的文件使用标准 ZIP。根目录的 `project.director` 是普通的可编辑工程 JSON，`作品说明.txt` 供人阅读，`package.sha256` 供客户端校验。模型及内嵌贴图使用 `Models/`，录音使用 `Media/`，参考图、分镜及 LUT 使用 `LookMedia/`，HDR 全景使用 `Environments/`。作者提供的文本附录和软件能够确认的素材授权说明放在 `Credits/`。内置演员和场地由接收方软件提供。新素材的作者、改编方法与许可可在作品说明中补充。

打开包时，客户端在新目录内验证 ZIP 成员路径、声明与实读大小、SHA 清单以及工程的实际资源引用，之后才切换当前工作现场。总展开容量上限为 4 GiB，成员数量上限为 8192，单素材上限为 1 GiB，单个工程 JSON 上限为 256 MiB，单个说明为 4 MiB。客户端普通异步解压与磁盘校验可取消。开始打包时，当前帧之后的编辑不进入刚刚创建的工程快照。

## 在隔离的 Windows Player 重跑

1. 在工程根目录运行 `python Tools/Verification/WorkPackage/package_case.py prepare <全新临时目录>`。该脚本从已获许可的发行示例组装一个演员、两段录音、分镜、画风参考、三维 LUT 和 HDR，全量文件留在新目录。
2. 复制工程，将本目录的 `WorkPackageProbe.cs` 放入副本的 `Assets/Runtime`。将副本的 `DirectorBuild.Windows` 使用的公司名改为独有测试名，再构建 Windows Player。
3. 将环境变量 `DIRECTOR_PACKAGE_CASE` 指向临时目录，`DIRECTOR_PACK_PROBE` 设为 `send`，用验证版 EXE 打开临时目录中的 `sender/source.director`。成功后目录中会出现作品包和 `send.json`。随后运行 `python Tools/Verification/WorkPackage/package_case.py checks <同一临时目录>` 检查包内文件字节，并生成两份故意不完整的测试副本。
4. 关闭发送方。移走刚建立的测试源目录以及 `send.json` 记载的独有测试缓存。将 `DIRECTOR_PACK_PROBE` 设为 `receive`，启动同一独立 EXE。它会打开作品包、保存一个改编、重新打开，再检查缺资源、损坏说明以及取消时的现场。读 `receive.json` 核对两次打开的目录、演员网格与编辑状态。
5. 同帧画面对照使用普通 Player 的 `--trace-still <工程> <输出.png> --width 480 --frame 21 --samples 20`。发送方输入为原工程，接收方输入为 `receive.json` 中的 `second`。发布版操作无需安装 Python 或 Unity。
