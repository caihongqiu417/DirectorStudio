"""Build a Win64 test client and check saved reference contours in two independent processes."""
import argparse
import json
from pathlib import Path
import shutil
import subprocess
import sys

here=Path(__file__).resolve().parent
src=here.parents[1]

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--editor",type=Path,required=True)
    parser.add_argument("--work",type=Path,required=True)
    parser.add_argument("--host",type=Path,help="Reuse an existing Unity build cache")
    parser.add_argument("--legacy",type=Path,help="A real saved pre-contour project with referenceMarks")
    args=parser.parse_args()
    work=args.work.resolve();host=args.host.resolve() if args.host else work/"Host";evidence=work/"Evidence"
    (host/"Assets").mkdir(parents=True,exist_ok=True);evidence.mkdir(parents=True,exist_ok=True)
    shutil.copyfile(here/"ContourSourceProbe.cs.txt",host/"Assets/ContourSourceProbe.cs")
    if args.legacy: shutil.copyfile(args.legacy,evidence/"legacy.director.json")
    exe=work/"Player/Director.exe"
    subprocess.run([sys.executable,str(src/"Tools/build_client.py"),"--unity",str(args.editor),"--host",str(host),"--out",str(exe)],check=True)
    for mode in ("author","reopen"):
        subprocess.run([str(exe),"-batchmode","-force-d3d11","-director-workspace",str(evidence/"Workspace"),
                        "-contours",mode,str(evidence),"-logFile",str(evidence/(mode+".log"))],check=True,timeout=300)
        receipt=json.loads((evidence/(mode+".json")).read_text("utf-8-sig"))
        assert not receipt["error"]
        print(mode,len(receipt["checks"]))

if __name__=="__main__":
    main()
