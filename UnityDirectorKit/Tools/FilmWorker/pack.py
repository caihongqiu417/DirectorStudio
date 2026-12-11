"""Archive only the optional Windows runtime. Extract beside the regular Director.exe."""
import argparse
import hashlib
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

if __name__=="__main__":
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--player",required=True,type=Path,help="Folder containing DirectorFilm.exe")
    ap.add_argument("--out",required=True,type=Path)
    args=ap.parse_args()
    root=args.player.resolve()
    required=["DirectorFilm.exe","UnityPlayer.dll","DirectorFilm_Data","MonoBleedingEdge"]
    for name in required:
        if not(root/name).exists():raise FileNotFoundError(root/name)
    args.out.parent.mkdir(parents=True,exist_ok=True)
    allowed=required+["UnityCrashHandler64.exe","D3D12","ThirdPartyNotices","WinPixEventRuntime.dll"]
    temporary=args.out.with_name(args.out.name+".tmp")
    with ZipFile(temporary,"w",compression=ZIP_DEFLATED,compresslevel=5) as archive:
        for name in allowed:
            path=root/name
            if not path.exists():continue
            for p in sorted(path.rglob("*")) if path.is_dir() else [path]:
                if p.is_file() and p.suffix.lower() not in {".pdb",".log"}:
                    archive.write(p,"Film/"+p.relative_to(root).as_posix())
    with ZipFile(temporary) as archive:
        damaged=archive.testzip()
        if damaged:raise ValueError(damaged)
    temporary.replace(args.out)
    with args.out.open("rb") as src: print(args.out,args.out.stat().st_size,hashlib.file_digest(src,"sha256").hexdigest())
