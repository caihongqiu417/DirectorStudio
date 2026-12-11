"""Bundle a built Windows director client and the editable works selected for distribution."""
import argparse
import json
import os
from pathlib import Path
import tempfile
import zipfile


ROOT = Path(__file__).resolve().parents[1]
BUNDLE = "导演工作台/"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--player", type=Path, required=True)
    parser.add_argument("--project", type=Path, action="append", default=[])
    parser.add_argument("--project-list", type=Path, action="append", default=[],
                        help="UTF-8 list of work paths, one per line, relative to the list file")
    parser.add_argument("--notice", type=Path, action="append", default=[])
    parser.add_argument("--project-note", type=Path, action="append", default=[], help="Place credits or a referenced companion in Projects")
    parser.add_argument("--reference", type=Path, action="append", default=[], help="Include a source image in References")
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    for listing in args.project_list:
        for line in listing.read_text(encoding="utf-8-sig").splitlines():
            if line.strip():
                args.project.append(listing.parent / line.strip())

    player = args.player.resolve()
    data_folder = player.parent / (player.stem + "_Data")
    if not player.is_file() or not data_folder.is_dir():
        parser.error("Select the built Player .exe beside its _Data directory")
    files = {player.name: player, "UnityPlayer.dll": player.parent / "UnityPlayer.dll"}
    for name in ("UnityCrashHandler64.exe", "GameAssembly.dll", "baselib.dll", "WinPixEventRuntime.dll"):
        source = player.parent / name
        if source.is_file():
            files[name] = source
    for folder in (data_folder, *(player.parent / n for n in ("MonoBleedingEdge", "D3D12", "ThirdPartyNotices"))):
        for source in folder.rglob("*"):
            if source.is_file() and source.suffix.lower() not in {".pdb", ".mdb", ".log"}:
                files[source.relative_to(player.parent).as_posix()] = source

    for source in (ROOT / "ThirdParty").iterdir():
        if source.is_file():
            files["ThirdParty/" + source.name] = source
    for relative in ("Tools/PrepareCast/ASSETS.md", "Tools/PrepareMapArt/ASSETS.md",
                     "Packages/com.cinematic.director/Runtime/Resources/CinematicGuest/Einar-Credits.txt"):
        files[relative] = ROOT / relative
    titles = []
    for source in args.project:
        if not source.name.lower().endswith(".director.json"):
            parser.error("A work must end in .director.json")
        work = json.loads(source.read_bytes())
        if work.get("version") != 1 or "cast" not in work or "map" not in work:
            parser.error(f"{source} is not a director work")
        titles.append(work.get("title") or source.name)
    for folder, sources in (("Projects", args.project), ("Projects", args.project_note), ("ThirdParty", args.notice), ("References", args.reference)):
        names = {name.casefold() for name in files}
        for source in sources:
            path = folder + "/" + source.name
            if path.casefold() in names:
                parser.error(f"Two files would be distributed as {path}")
            files[path] = source
            names.add(path.casefold())

    launcher = '@echo off\r\nstart "" "%~dp0' + player.name + '" -director-workspace "%~dp0Projects" %*\r\n'
    guide = ("解压后双击「启动.cmd」。右上角「新建」可从空场开始，「打开」可继续一份作品。\n"
             "在「地图 → 场景」选俯视图，可展开「图幅与标尺」输入长边米数，或点图上两点定尺，再点击生成地形。\n"
             "在「演员 → 步态与步幅」展开「指定一段走位的动作」，用左右箭头选走位段，再点该演员可用的动作。\n"
             "在「演员 → 步态与步幅」切换「双脚随地面高低调整」，播放时间线观察鞋跟和前掌。圈改地面后，可在地图图层里改升降米数再试走。\n"
             "已标定鞋型的演员还可勾选「落脚时固定脚掌位置」。用同一段折返开关对照鞋底滑动和膝盖动作。\n"
             "已绑定相机的两幅参考图可在「地图 → 场景 → 两图定位」标出同一处地标，量距离或落下摆件。\n"
             "载入带有透视原画的作品，可在地图参考板与灯光页将原画与舞台左右对照。\n"
             "「演员 → 手脚接触」可选演员、摆件或舞台落点，并把区间写入时间线。\n"
             "在「镜头」选择录制画幅和 PNG 或 JPG，点「录制排演」输出 24 fps 帧序列。\n"
             "可编辑工程在 Projects 文件夹，素材署名和许可见 ThirdParty。\n"
             "可选的电影渲染包解压到 Director.exe 所在的文件夹，保留 Film/DirectorFilm.exe 的目录结构。\n")
    if titles:
        guide += f"\n随包作品（共 {len(titles)} 份）\n" + "\n".join(titles) + "\n"
    if args.reference:
        guide += "\n俯视原图位于 References 文件夹。在「地图 → 场景」点「选俯视图」可重新导入。\n"
    args.out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=args.out.parent, delete=False) as handle:
        temporary = Path(handle.name)
    try:
        with zipfile.ZipFile(temporary, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as archive:
            for name, source in sorted(files.items()):
                archive.write(source, BUNDLE + name)
            archive.writestr(BUNDLE + "启动.cmd", launcher.encode("utf-8"))
            archive.writestr(BUNDLE + "使用说明.txt", guide.encode("utf-8-sig"))
        with zipfile.ZipFile(temporary) as archive:
            bad = archive.testzip()
            if bad:
                raise IOError(f"Damaged ZIP entry: {bad}")
        os.replace(temporary, args.out)
    finally:
        temporary.unlink(missing_ok=True)
    print(args.out)


if __name__ == "__main__":
    main()
