"""在独立 Player 中逐帧测量可见鞋面到地面的有符号垂直距离。"""
import argparse
import copy
import hashlib
import json
import os
from pathlib import Path
import runpy
import shutil
import subprocess
import tempfile
import zipfile
from urllib.request import urlopen

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]


def load(path):
    return json.loads(path.read_text("utf-8-sig"))


def fixtures(inputs, folder):
    folder.mkdir(parents=True, exist_ok=True)
    walk = inputs / "MotionTravel"
    jump = inputs / "GuardTakeFinal/Candidate"
    terrain = load(inputs / "TerrainFeet/横坡.director")["stage"]["terrain"]
    cast=ROOT/"Assets/StreamingAssets/Casting"
    bank=ROOT/"Assets/StreamingAssets/Locomotion"
    shipped={load(cast/actor/(actor+".json"))["asset"][8:]+".glb":cast/actor/(actor+".glb") for actor in ("Einar","Sintel")}
    shipped.update({m["asset"][4:]+".bvh":bank/m["file"] for m in load(bank/"catalog.json")["motions"]})
    for actor in ("Einar", "Sintel"):
        take = load(walk / (actor+"-travel.director"))
        for kind in ("studio", "slope"):
            stage = take["stage"]
            if kind == "slope":
                stage["set"] = "Terrain"
                stage["terrain"] = copy.deepcopy(terrain)
            (folder/(actor+"-"+kind+".director")).write_text(json.dumps(take, ensure_ascii=False), "utf8")
            if kind=="studio":
                native=copy.deepcopy(take);native["actors"][0]["keepSourceFeet"]=True
                (folder/(actor+"-source.director")).write_text(json.dumps(native,ensure_ascii=False),"utf8")
                if actor=="Sintel":
                    deck=copy.deepcopy(take)
                    deck["props"]=[dict(id="deck",name="木阶",asset="FloorTile",position=dict(x=0,y=.24,z=0),
                        scale=dict(x=.65,y=1,z=1),walkSurface=True)]
                    (folder/"Sintel-module.director").write_text(json.dumps(deck,ensure_ascii=False),"utf8")
                    for label,shift in (("approach",1.4),("leave",-1.4),("far",12)):
                        other=copy.deepcopy(deck);other["props"][0]["position"]["x"]+=shift
                        (folder/("Sintel-"+label+".director")).write_text(json.dumps(other,ensure_ascii=False),"utf8")
        if actor=="Sintel":
            loft=take["actors"][0]
            loft["position"]["y"]+=.42
            for key in loft["path"]: key["position"]["y"]+=.42
            (folder/"Sintel-slope-raised.director").write_text(json.dumps(take,ensure_ascii=False),"utf8")
    shutil.copyfile(jump / "真实跳跃.director", folder / "Sintel-jump.director")
    einar=load(folder/"Einar-studio.director")
    leap=load(folder/"Sintel-jump.director")
    leap["actors"][0]["asset"]=einar["actors"][0]["asset"]
    leap["actors"][0]["name"]=einar["actors"][0]["name"]
    leap["importedCast"]=einar["importedCast"]
    (folder/"Einar-jump.director").write_text(json.dumps(leap,ensure_ascii=False),"utf8")
    for scope in ("Models","Motions"):
        dest = folder / scope
        dest.mkdir(exist_ok=True)
        required=set()
        for p in folder.glob("*.director"):
            take=load(p)
            group="importedCast" if scope=="Models" else "importedMotions"
            for item in take[group]:
                required.add(item["asset"].split(":",1)[-1]+(".glb" if scope=="Models" else ".bvh"))
        for name in required:
            src=next((d/scope/name for d in (walk,jump) if (d/scope/name).exists()),None)
            target=dest/name
            if target.is_file(): continue
            src=src or shipped.get(name)
            if src:shutil.copyfile(src,target)
            elif name=="52ce2d122aab299d0abed89dcb202be6cc431cb42fc038b3efd3169ce52a0f79.bvh":
                url="https://raw.githubusercontent.com/una-dinosauria/cmu-mocap/09a07f54f3bbb58797325f009282d0b2048a2871/data/013/13_11.bvh"
                with urlopen(url,timeout=30) as response:body=response.read()
                if hashlib.sha256(body).hexdigest()!=target.stem:raise ValueError("CMU 13_11 SHA256 不同")
                target.write_bytes(body)
            else:raise FileNotFoundError(name)


if __name__=="__main__":
    ap=argparse.ArgumentParser()
    ap.add_argument("output",type=Path)
    ap.add_argument("--inputs",type=Path,help="已有 MotionTravel 和 GuardTakeFinal 原始工程所在的 Evidence 根目录")
    ap.add_argument("--player",type=Path,required=True)
    ap.add_argument("--revision")
    ap.add_argument("--film",action="store_true")
    ap.add_argument("--film-only",nargs="+",metavar="TAKE",help="只录指定完整工程，每个工程独立输出逐帧图像")
    ap.add_argument("--timing",action="store_true")
    ap.add_argument("--contact-packs",type=Path)
    ap.add_argument("--pattern",default="*.director")
    ap.add_argument("--unity",type=Path,default=Path("D:/ProgramFiles/Unity6.2/Editor/Data"))
    opt=ap.parse_args()
    out=opt.output.resolve()
    out.mkdir(exist_ok=True,parents=True)
    if opt.inputs:inputs=opt.inputs.resolve()
    else:
        inputs=out/"input-scenes"
        with zipfile.ZipFile(HERE/"fixtures.zip") as archive:archive.extractall(inputs)
    fixtures(inputs,out/"projects")
    tools=runpy.run_path(str(ROOT/"Tools/Verification/PoseTiming/verify.py"))
    with tempfile.TemporaryDirectory(prefix="boot-surface-") as work:
        exe=tools["private_player"](opt.player.resolve(),Path(work),opt.unity,HERE/"BootClearanceProbe.cs",revision=opt.revision)
        env=dict(os.environ,BOOT_QA_FOLDER=str(out/"projects"),BOOT_QA_CSV=str(out/"boots.csv"),BOOT_QA_PATTERN=opt.pattern)
        if opt.film or opt.film_only: env["BOOT_QA_FILM"]=str(out/"film")
        if opt.film_only: env["BOOT_QA_FILM_ONLY"]=",".join(opt.film_only)
        if opt.timing: env["BOOT_QA_TIME"]=str(out/"timing.csv")
        if opt.contact_packs:
            env["BOOT_QA_CONTACT"]=str(opt.contact_packs.resolve())
            env["BOOT_QA_GUARD_CSV"]=str(out/"guard.csv")
        subprocess.run([str(exe),"-batchmode","-force-d3d11","-screen-width","400","-screen-height","300","-logFile",str(out/"player.log")],cwd=exe.parent,env=env,timeout=900,check=True)
