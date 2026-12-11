# 在两个干净宿主安装导演工作台

0.2.4 的两个实际 Win64 宿主都打开了《岸边扶臂》。回执记录双人的接触误差，以及关闭导演工作台后，宿主自有相机和碰撞方块的状态。[本次安装与运行记录](../../Examples/Verification/SDK-0.2.4.json)

玩家直接启动 Windows 客户端。开发者可在 Unity Package Manager 的加号菜单选 **Install package from tarball…**，选中交付的 `.tgz`。打开自己的运行场景时，从 C# 调用 `DirectorWorkbench.Open()` 即可进入同一个工作台。工作台使用独立的排演场和 3D 物理场景。[Unity 的本地压缩包安装说明](https://docs.unity3d.com/6000.2/Documentation/Manual/upm-ui-tarball.html)

验证脚本从指定源码运行 `npm pack --ignore-scripts`，逐一核对压缩包中每个文件与源文件的 SHA-256。两个新建项目各自持有压缩包的一个副本，在 `Packages/manifest.json` 以 `file:../Input/<包名>.tgz` 引用。独立的 Unity 编辑器进程把各自的场景构建为 Windows Player，读取真正的 `packages-lock.json`、`PackageInfo` 和 `Library/PackageCache`。脚本会将缓存内每个 Runtime 文件与 TGZ 对照。[Unity 本地路径约定](https://docs.unity3d.com/6000.2/Documentation/Manual/upm-localpath.html) · [npm pack](https://docs.npmjs.com/cli/v11/commands/npm-pack/)

两个 Windows Player 都用发布入口打开《岸边扶臂》的副本，跳到 2.4 秒，读取掌与护臂的接触状态、两者间隙和可见护臂模型，再保存当前场景。空场宿主起步时无相机。第二个宿主已有一部开启的相机，以及距导演舞台原点 30 米、具有自身碰撞体的箱子。它会同时检查进入排演场时隐藏了预留图层，离开时还原原相机的掩码，并用宿主自己的物理世界向箱子发射检测射线。

运行环境为 Windows、Unity 6000.2.6f2、Node/npm、安装了 Pillow 和 pywin32 的 Python 3.11 或更高版本。在 UnityDirectorKit 根目录运行下列命令，将 `--source` 指向实际交付源树，`--output` 指向一个新的目录。每个宿主各写一份 `installation.json`、`runtime.json`、`viewport.png`、`proof.json` 和编辑器/Player 日志。

```powershell
python Tools/VerifyUPM/verify.py --source Packages/com.cinematic.director --output C:/DirectorTrials/new-trial --unity D:/ProgramFiles/Unity6.2/Editor/Unity.exe --project "Examples/ForearmContact.director.json"
```
