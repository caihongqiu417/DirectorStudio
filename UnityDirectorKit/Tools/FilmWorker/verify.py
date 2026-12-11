"""Exercise the delivered worker with actual director projects. Requires Pillow and NumPy for pixel checks."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import time

import numpy as np
from PIL import Image

root=Path(__file__).resolve().parents[2]

def save(path,value):
    path.write_text(json.dumps(value,ensure_ascii=False,indent=2),encoding="utf-8")

def run(exe, folder, project, *, first=0,count=1,samples=4,cancel=False,fail=False,width=384,height=216):
    folder.mkdir(parents=True,exist_ok=False)
    frames=folder/"frames"
    frames.mkdir()
    job=dict(project=str(project.resolve()),output=str(frames.resolve()),width=width,height=height,
             fps=24,firstFrame=first,frameCount=count,samples=samples)
    save(folder/"job.json",job)
    cmd=[str(exe),"-batchmode","-force-d3d12","-film-job",str(folder/"job.json"),"-logFile",str(folder/"worker.log")]
    process=subprocess.Popen(cmd,cwd=exe.parent,creationflags=getattr(subprocess,"CREATE_NO_WINDOW",0))
    try:
        if cancel:
            until=time.monotonic()+120
            while not (frames/"000000.png").exists() and process.poll() is None and time.monotonic()<until:
                time.sleep(.1)
            if process.poll() is not None or not (frames/"000000.png").exists(): raise AssertionError("Did not reach a cancellable rendered frame")
            (frames/"cancel.request").touch()
        code=process.wait(timeout=3600)
    finally:
        if process.poll() is None:process.terminate()
    receipt=json.loads((frames/"report.json").read_text("utf-8-sig"))
    state=json.loads((frames/"progress.json").read_text("utf-8-sig"))
    assert receipt["state"]==state["state"]==("cancelled" if cancel else "failed" if fail else "completed"),(code,state)
    assert (code==0)==(not(cancel or fail)),(code,receipt)
    images=sorted(frames.glob("*.png"))
    assert len(images)==state["done"]==len(receipt["frames"])
    if cancel:assert 0<len(images)<count
    if fail:assert not images
    result=dict(code=code,state=state["state"],frames=len(images),samples=samples,seconds=receipt["elapsedSeconds"],
                device=receipt["device"],sourceSHA256=hashlib.sha256(project.read_bytes()).hexdigest())
    if not fail and not cancel:
        assert len(images)==count
        assert all(frame["frame"]==first+i and frame["firstIteration"]==1 and frame["lastIteration"]==samples for i,frame in enumerate(receipt["frames"]))
        assert [p.name for p in images]==[f"{i:06}.png" for i in range(count)]
        previous=None
        deviation=[]; diffs=[]
        for p in images:
            with Image.open(p) as img:
                assert img.size==(width,height)
                pixels=np.asarray(img.convert("RGB"),dtype=np.float32)
            deviation.append(float(pixels.std(axis=(0,1)).mean()))
            if previous is not None:diffs.append(float(np.abs(previous-pixels).mean()))
            previous=pixels
        assert min(deviation)>3,deviation
        if len(diffs)>1:assert max(diffs)>.1,diffs
        result.update(pixelStdRange=[min(deviation),max(deviation)],meanAdjacentPixelDifference=float(np.mean(diffs)) if diffs else 0,
                      skinnedParts=receipt["skinnedParts"],terrainTextures=receipt["terrainTextures"],sky=receipt["sky"],
                      cast=receipt["projectCast"],maxSkillTriangles=max(f["skillTriangles"] for f in receipt["frames"]))
    return result

if __name__=="__main__":
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--exe",required=True,type=Path)
    ap.add_argument("--out",required=True,type=Path)
    ap.add_argument("--smoke",action="store_true")
    args=ap.parse_args()
    exe=args.exe.resolve();out=args.out.resolve()
    out.mkdir(parents=True,exist_ok=True)
    coast=root/"Examples/TideCoast.director.json"
    slope=next((root/"Examples/Verification/Footing").glob("*.director.json"))
    laps=2 if args.smoke else 96
    summary={}
    for name,project,first,count in [("slope",slope,0,laps),("coast",coast,0 if not args.smoke else 100,3 if args.smoke else 313)]:
        summary[name]=run(exe,out/name,project,first=first,count=count)
        save(out/"verification.json",summary)
    if not args.smoke:
        edited=json.loads(slope.read_text("utf-8-sig"))
        bright=max(edited["lighting"]["lights"],key=lambda light: light["intensity"])
        bright["enabled"]=False
        without_key=out/"lamp-disabled.director.json"
        save(without_key,edited)
        summary["lampDisabled"]=run(exe,out/"lampDisabled",without_key)
        def rgb(path):
            with Image.open(path) as image:return np.asarray(image.convert("RGB"),dtype=np.float32)
        same_camera=rgb(out/"slope/frames/000000.png")
        dark=rgb(out/"lampDisabled/frames/000000.png")
        difference=float(np.abs(same_camera-dark).mean())
        if difference<1:raise AssertionError("Disabling the project's brightest lamp did not affect the rendered frame")
        summary["lampDisabled"]["sameCameraMeanPixelDifference"]=difference
        summary["cancel"]=run(exe,out/"cancel",coast,count=32,samples=16,cancel=True)
        broken=out/"broken.director.json";broken.write_text('{"version":999}',encoding="utf-8")
        summary["invalidProject"]=run(exe,out/"invalidProject",broken,fail=True)
        missing=json.loads(slope.read_text("utf-8-sig"))
        missing["cast"]["actors"][0]["appearance"]="verification:absent-performer"
        input_missing=out/"missing-actor.director.json"
        save(input_missing,missing)
        summary["missingActor"]=run(exe,out/"missingActor",input_missing,fail=True)
        missing=json.loads(slope.read_text("utf-8-sig"))
        missing["map"].setdefault("placements",[]).append({"id":"verify-absent","assetId":"verification:absent-prop"})
        input_missing=out/"missing-prop.director.json"
        save(input_missing,missing)
        summary["missingProp"]=run(exe,out/"missingProp",input_missing,fail=True)
        missing=json.loads(slope.read_text("utf-8-sig"))
        missing["map"].setdefault("referenceBlocks",[]).append({"id":"verify-block","name":"test block",
            "assetId":"verification:absent-block-model","size":{"x":2,"y":2,"z":2}})
        input_missing=out/"missing-block.director.json"
        save(input_missing,missing)
        summary["missingBlock"]=run(exe,out/"missingBlock",input_missing,fail=True)
        save(out/"verification.json",summary)
    print(json.dumps(summary,ensure_ascii=True,indent=2))
