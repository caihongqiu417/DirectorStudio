"""编译独立候选，操作工作台，再对同期双人排演逐帧读回，可选导出原速双人影片。"""
import argparse
from pathlib import Path
import runpy
import shutil
import subprocess
from zipfile import ZipFile

from contact_film import film
from contact_package import pack
from contact_readback import verify
from contact_window import author,move_route


if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--project",type=Path,required=True,help="含有 Unity Library/Bee 的同仓库 checkout")
    p.add_argument("--player",type=Path,required=True);p.add_argument("--unity-data",type=Path,required=True)
    p.add_argument("--pack",type=Path,required=True,help="InHAC 同期拳击练习包")
    p.add_argument("--out",type=Path,required=True);p.add_argument("--film",action="store_true")
    a=p.parse_args()
    tool=Path(__file__).resolve().parent;folder=a.out.resolve();folder.mkdir(parents=True,exist_ok=True)
    revision=subprocess.check_output(["git","rev-parse","HEAD"],cwd=tool,text=True).strip()
    qa=runpy.run_path(str(a.project.resolve()/"Tools/Verification/PoseTiming/verify.py"))
    exe=qa["private_player"](a.player.resolve(),folder,a.unity_data.resolve(),tool/"ActorContactReadback.cs",revision=revision)
    source=folder/"author"
    with ZipFile(a.pack) as archive:archive.extractall(source)
    shutil.copyfile(source/"project.director",source/"baseline.director")
    author(exe,source)
    move_route(exe,source)
    verify(exe,source)
    if a.film:
        film(exe,source)
        pack(exe,source,a.pack.resolve())
