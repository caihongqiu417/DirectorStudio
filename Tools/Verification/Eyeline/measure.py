"""Read sampled actor/prop transforms using a private diagnostic build. The stock film is rendered separately."""
import argparse
import math
import os
from pathlib import Path
import runpy
import tempfile
import sys
from make_study import ROOT

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent/"Mocap"))
from player_import import company, read, write

def distance(a, b):
    return math.dist([a[k] for k in "xyz"], [b[k] for k in "xyz"])

def angle(sample):
    direction = [sample["targetPoint"][k]-sample["leftEyePosition"][k] for k in "xyz"]
    L = math.hypot(*direction)
    dot = sum(d*sample["leftEyeForward"][k]/L for d,k in zip(direction,"xyz"))
    return math.degrees(math.acos(min(1,max(-1,dot))))

def measure(player, doc, out, unity):
    out.mkdir(exist_ok=True, parents=True)
    harness = runpy.run_path(str(HERE.parent/"PoseTiming/verify.py"))
    temporary = Path(tempfile.mkdtemp(prefix="DirectorEyelineQA-"))
    probe = harness["private_player"](player, temporary, unity, HERE/"EyelineProbe.cs")
    company(probe.parent/"DirectorStudio_Data", "Director Studio", "DirEyes"+os.urandom(4).hex())
    raw = out/"逐帧骨骼与罗盘.json"
    harness["command"](probe, [doc], out/"独立探针.log", dict(os.environ,DIRECTOR_EYELINE_PROBE=str(raw)))
    data = read(raw)
    assert not data["failure"],data["failure"]
    rows = data["samples"]
    regular = [r for r in rows if r["order"]=="forward"]
    assert len(regular)==144
    for r in regular:
        for who in ("giver","receiver"):
            s = r[who]
            assert s["hasHead"] and s["hasLeftEye"] and s["hasRightEye"] and s["hasTargetPoint"],(r["frame"],who)
            if s["target"]=="compass":assert distance(s["targetPoint"],r["compass"])<1e-5,(r["frame"],who)
    assert regular[62]["owner"]=="giver" and regular[63]["owner"]=="receiver"
    assert rows[-1]["owner"]=="giver" and not rows[-1]["reachable"]
    assert all(t["found"] and t["error"]<.004 and t["weight"]>.99 for t in regular[63]["tips"])
    assert all(t["found"] and t["error"]<.004 for t in regular[82]["tips"][2:])
    assert data["headReturnAngle"]>8 and data["leftEyeReturnAngle"]>12
    assert data["forwardReverseEyeError"]<.06 and data["forwardReverseCompassError"]<1e-5
    assert abs(distance(rows[-2]["receiver"]["targetPoint"],regular[63]["receiver"]["targetPoint"])-.2)<1e-4
    assert distance(rows[-2]["receiverPalm"],regular[63]["receiverPalm"])<1e-5
    landmarks={}
    for f in [36,37,39,41,46,52,63,76,82,99,104,106,108,114,119,124]:
        r=regular[f];s=r["receiver"]
        landmarks[str(f)]=dict(to=s["target"],eyes=s["eyeProgress"],head=s["headProgress"],
                               leftEyeAngularErrorDegrees=round(angle(s),3),owner=r["owner"],
                               compassViewport=r["compassViewport"])
    summary=dict(source=str(doc),sourcePlayer=str(player), diagnosticAssembly=str(probe),
                 fps=24, frames=len(regular), handoffFrame=63, ownerBefore=regular[62]["owner"],ownerAfter=regular[63]["owner"],
                 unreachableOwner=rows[-1]["owner"],tipErrorsMmAt63=[round(t["error"]*1000,4) for t in regular[63]["tips"]],
                 receiverTipErrorsMmAt82=[round(t["error"]*1000,4) for t in regular[82]["tips"][2:]],
                 lookReturnWorldDegrees=dict(head=data["headReturnAngle"],leftEye=data["leftEyeReturnAngle"]),
                 moveOfPropCenter37to82Meters=distance(regular[37]["compass"],regular[82]["compass"]),
                 returnSeekEyeErrorDegrees=data["forwardReverseEyeError"],returnSeekPropErrorMeters=data["forwardReverseCompassError"],
                 landmarks=landmarks)
    write(out/"实际角色交接与转眼.json",summary)
    return summary

if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("player",type=Path)
    p.add_argument("--dir",type=Path,default=ROOT/"Evidence/Eyeline10")
    p.add_argument("--unity",type=Path,default=Path("D:/ProgramFiles/Unity6.2/Editor/Data"))
    a=p.parse_args();r=measure(a.player.resolve(),a.dir.resolve()/"作者工程/渡口回望.director",a.dir.resolve(),a.unity.resolve())
    print(r["tipErrorsMmAt63"],r["lookReturnWorldDegrees"])
