"""Build and test a separate Film Player with an external mesh and registered actor profile."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
import numpy as np
from PIL import Image
from verify import run,save,root

def make_assets(directory):
    profiles=directory/"Resources/DirectorCastProfiles"
    meshes=directory/"Resources/DirectorFilmPlacements"
    profiles.mkdir(parents=True,exist_ok=True)
    meshes.mkdir(parents=True,exist_ok=True)
    einar=root/"Packages/com.cinematic.director/Runtime/Resources/DirectorCastProfiles/Einar.asset"
    data=einar.read_text("utf-8-sig")
    data,count=re.subn(r"(?m)^  appearanceId: [^\n]+","  appearanceId: film-test-costume",data)
    assert count==1
    (profiles/"Costume.asset").write_text(data,encoding="utf-8")
    # Three original cuboids in meters form a tall asymmetric arch; no extra art assets are required.
    vertices=[]; faces=[]
    for x0,y0,z0,x1,y1,z1 in [(-.8,0,-.14,-.55,1.94,.14),(.5,0,-.14,.87,2.16,.14),(-.8,1.8,-.14,.87,2.02,.14)]:
        start=len(vertices)+1
        vertices.extend([(x0,y0,z0),(x1,y0,z0),(x1,y1,z0),(x0,y1,z0),(x0,y0,z1),(x1,y0,z1),(x1,y1,z1),(x0,y1,z1)])
        faces.extend([[start+i for i in q] for q in [(3,2,1,0),(4,5,6,7),(0,4,7,3),(1,2,6,5),(3,7,6,2),(0,1,5,4)]])
    obj="o film-test-arch\n"+"".join("v %s %s %s\n"%v for v in vertices)+"".join("f "+" ".join(map(str,q))+"\n" for q in faces)
    (meshes/"film-test-arch.obj").write_text(obj,encoding="ascii")

if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    for name in ["unity","work","out"]:
        p.add_argument("--"+name,required=True,type=Path)
    p.add_argument("--stock",type=Path,help="Compare the same project against the ordinary distributed worker")
    opt=p.parse_args();out=opt.out.resolve();work=opt.work.resolve();out.mkdir(parents=True,exist_ok=True)
    content=out/"AssetInput";make_assets(content)
    exe=out/"Film/DirectorFilm.exe"
    subprocess.run([sys.executable,str(Path(__file__).with_name("build.py")),"--work",str(work),"--unity",str(opt.unity),
        "--content",str(content),"--player-dir",str(exe.parent)],check=True)
    slope=next((root/"Examples/Verification/Footing").glob("*.director.json"))
    project=json.loads(slope.read_text("utf-8-sig"))
    project["cast"]["actors"][0]["appearance"]="film-test-costume"
    prop={"id":"custom-arch-001","assetId":"film-test-arch","position":{"x":5.5,"y":-3.2},"yaw":0}
    project["map"]["placements"].append(prop)
    near=out/"foreground.director.json";save(near,project)
    a=run(exe,out/"near",near,first=0,samples=8)
    prop["position"]={"x":-9.0,"y":6.0}
    far=out/"moved.director.json";save(far,project)
    b=run(exe,out/"moved",far,first=0,samples=8)
    left=np.asarray(Image.open(out/"near/frames/000000.png"),dtype=np.float32)
    right=np.asarray(Image.open(out/"moved/frames/000000.png"),dtype=np.float32)
    delta=np.abs(left-right)
    change=float((delta.max(axis=2)>8).mean())
    assert a["cast"]==b["cast"]==1 and a["skinnedParts"]==b["skinnedParts"]>0
    assert change>.005,(change,delta.mean())
    summary={"inputs":{str(f.relative_to(content)):hashlib.sha256(f.read_bytes()).hexdigest() for f in content.rglob("*") if f.is_file()},
             "mesh":"film-test-arch","appearance":"film-test-costume","rig":"stock Einar, separate profile ID",
             "near":a,"moved":b,"fractionPixelsChangedAbove8":change,"meanRGBDifference":float(delta.mean())}
    if opt.stock:
        baseline=run(opt.stock.resolve(),out/"stock-catalog",near,fail=True)
        receipt=json.loads((out/"stock-catalog/frames/report.json").read_text("utf-8-sig"))
        assert "film-test-costume" in receipt["message"]
        summary["stockCatalogSameInput"]=dict(baseline,reason=receipt["message"])
    save(out/"content-verification.json",summary);print(summary)
