"""在两副实际演员骨架上走正式的 BVH 入轨、片段采样和映射入口。"""
from pathlib import Path
import json
import os
import runpy
import shutil
import subprocess
import sys
import tempfile
import zipfile

tool=Path(__file__).resolve().parent
root=tool.parents[2]
out=root/"Evidence/CombatLibrary"
out.mkdir(exist_ok=True,parents=True)
lib=runpy.run_path(str(root/"Tools/Verification/PoseTiming/verify.py"))
with tempfile.TemporaryDirectory(prefix="DirectorCombatMotions-") as temp:
    work=Path(temp)
    probe=Path(sys.argv[1]).resolve() if len(sys.argv)>1 else tool/"CombatLibraryProbe.cs"
    exe=lib["private_player"](root/"Build/Windows/DirectorStudio.exe",work,Path("D:/ProgramFiles/Unity6.2/Editor/Data"),probe)
    streaming=exe.parent/"DirectorStudio_Data/StreamingAssets/Examples/Motions"
    streaming.mkdir(exist_ok=True,parents=True)
    published=root/"Assets/StreamingAssets/Examples/Motions"
    catalog=json.loads((published/"combat.json").read_text("utf8"))
    for filename in ["combat.json","paired.json"]+[x["motion"]["asset"][4:]+".bvh" for x in catalog["moves"]]:
        shutil.copyfile(published/filename,streaming/filename)
    bundle=next((root/"Tools/Guide/练习作品").glob("*Sintel*.directorpack"))
    with zipfile.ZipFile(bundle) as z:z.extractall(work/"project")
    log=out/(probe.stem+".log");project=work/"project/project.director"
    subprocess.run([str(exe),"-batchmode","-force-d3d11","-screen-width","640","-screen-height","360","-logFile",str(log),str(project)],
        cwd=exe.parent,check=True,timeout=600,env=dict(os.environ,DIRECTOR_COMBAT_LIBRARY=str(out)))

print(out/(probe.stem+".log"))
