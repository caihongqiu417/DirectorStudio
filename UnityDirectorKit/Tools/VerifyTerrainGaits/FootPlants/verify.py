"""Build and measure the normal Windows motion evaluator on the original slope and two real actor rigs."""
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys

HERE = Path(__file__).resolve().parent
KIT = HERE.parents[2]
sys.path.insert(0,str(KIT / "Tools/VerifyUPM"))
from verify import private_player


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--editor",type=Path,required=True)
    parser.add_argument("--host",type=Path,required=True)
    parser.add_argument("--skip-build",action="store_true")
    parser.add_argument("--frames",action="store_true")
    args=parser.parse_args()
    host=args.host.resolve()
    if not (host/"Assets/TerrainGaitProbe.cs").is_file():
        parser.error("First prepare the isolated terrain-gait host as described in ../README.md")
    out=host/"Out/FootPlants"
    out.mkdir(exist_ok=True,parents=True)
    exe=out/"Player/Director.exe";exe.parent.mkdir(exist_ok=True)
    original=KIT/"Examples/Verification/Footing/坡道落脚排演.director.json"
    work=json.loads(original.read_bytes());work["title"]="支撑脚与折返排演"
    (out/"work.director.json").write_text(json.dumps(work,ensure_ascii=False),encoding="utf8")
    env=os.environ.copy()
    env.setdefault("ALLUSERSPROFILE",env.get("PROGRAMDATA",""))
    env.update(DIRECTOR_CLIENT_OUTPUT=str(exe),DIRECTOR_FOOT_PLANT=str(out),DIRECTOR_PLANT_FRAMES="1" if args.frames else "0")
    if not args.skip_build:
        shutil.copyfile(HERE/"FootPlantProbe.cs.txt",host/"Assets/FootPlantProbe.cs")
        subprocess.run([args.editor,"-batchmode","-nographics","-quit","-buildTarget","Win64","-projectPath",host,
                        "-executeMethod","CinematicDirector.EditorTools.DirectorBuild.BuildWindows","-logFile",out/"build.log"],
                       env=env,check=True,timeout=1800)
    private_player(exe,out,env)
    receipt=json.loads((out/"result.json").read_bytes())
    if receipt["error"]:raise RuntimeError(receipt["error"])
    subprocess.run([sys.executable,HERE/"assess.py",out],check=True)
    if args.frames:
        subprocess.run([sys.executable,HERE/"movie.py",out],check=True)
    print(out)


if __name__=="__main__":main()
