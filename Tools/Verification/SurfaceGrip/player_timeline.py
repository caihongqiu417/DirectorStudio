"""1280×800 Windows Player regression for dragging two props used by one actor.

python Tools/Verification/SurfaceGrip/player_timeline.py <DirectorStudio.exe> <single-cup.directorpack> <new-output-dir>
The included practice project is Tools/Guide/练习作品/自选握点·青釉杯.directorpack.
Optional fourth argument: an existing two-cup .director fixture. Its stable IDs and scene data are retained.
The original package and fixture are read only. The Player gets a separate temporary company and model cache.
"""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time
import uuid
import zipfile

tools_dir=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(tools_dir/"Mocap"))
from player_import import PlayerWindow,click,close,company,digest,field,launch,picker,read,wait,write

def verify(exe,package,out,fixture=None):
    out.mkdir(parents=True,exist_ok=False)
    temp=Path(tempfile.mkdtemp(prefix="DirectorGripLimits-"))
    player=temp/"Player"
    shutil.copytree(exe.parent,player)
    data=player/"DirectorStudio_Data"
    private="DirGrip"+os.urandom(4).hex()
    company(data,"Director Studio",private)
    state=dict(tmp=str(temp),exe=str(player/exe.name))

    # The second cue starts six frames after the first ends. Both on-screen bars remain wide enough to trim.
    models=temp/"Scenes"/"Models";models.mkdir(parents=True)
    with zipfile.ZipFile(package) as z:
        doc=json.loads(z.read("project.director"))
        asset=doc["props"][0]["asset"][4:]+".glb"
        (models/asset).write_bytes(z.read("Models/"+asset))
    assert doc["duration"]==48 and len(doc["props"])==len(doc["actors"])==1 and doc["props"][0]["wear"][0]["surfaceGrip"]
    if fixture:
        doc=read(fixture)
    else:
        clone=json.loads(json.dumps(doc["props"][0]));clone["id"]=uuid.uuid4().hex;clone["name"]="第二只杯"
        clone["wear"][0]["id"]=uuid.uuid4().hex;doc["props"].append(clone)
    assert all(p["asset"]=="glb:"+asset[:-4] for p in doc["props"])
    first,second=[p["wear"][0] for p in doc["props"]]
    first.update(start=0,end=17);second.update(actor=first["actor"],joint=first["joint"],start=24,end=47,surfaceGrip=True)
    results=[]
    def limits(result):return [[p["wear"][0]["start"],p["wear"][0]["end"]] for p in result["props"]]
    def check(label,before,span):
        click(w,943,28);time.sleep(.18);after=read(path)
        expected=json.loads(json.dumps(before))
        for p,(a,b) in zip(expected["props"],span):p["wear"][0].update(start=a,end=b)
        assert after==expected,(label,limits(after),span)
        w.capture(out/(label+".png"));results.append(dict(check=label,spans=limits(after)))
        return after
    def drag(x,end):
        subprocess.run([sys.executable,str(tools_dir/"Wrist/window.py"),str(state["pid"]),"drag",
                        str(x),"786",str(end),"786"],check=True)
    hand=first["joint"];other_hand="LeftHand" if hand=="RightHand" else "RightHand"
    for case,side,grip in (("同一只手",hand,True),("另一只手",other_hand,True),("同腕普通饰物",hand,False)):
        before=json.loads(json.dumps(doc));before["props"][1]["wear"][0].update(joint=side,surfaceGrip=grip)
        path=models.parent/(case+".director");write(path,before)
        launch(state,path,case);w=PlayerWindow(state["pid"])
        try:
            click(w,98,577);click(w,1119,130)
            if case=="同一只手":
                field(w,1058,675,"45","112")
                click(w,1128,765)
                w.capture(out/"未确认的112度试戴.png")
            drag(440,615)
            if case!="同一只手":
                check(case,before,[[12,29],[24,47]]);continue
            expected=[[6,23],[24,47]]
            final=check("中段在第二只杯前停止",before,expected)
            assert final["props"][0]["wear"][0]["gripRoll"]==45
            drag(640,785);check("第一只杯尾端受限",before,expected)
            click(w,98,607);drag(644,554);check("第二只杯首端受限",before,expected)
            click(w,667,28);check("撤销一次回到原区间",before,[[0,17],[24,47]])
            click(w,732,28);check("重做恢复相邻区间",before,expected)
            author=path
        finally:close(state)
    receiver="DirGrip"+os.urandom(4).hex()
    company(data,private,receiver)
    assert not (Path(os.environ["USERPROFILE"])/"AppData/LocalLow"/receiver).exists()
    launch(state,author,"收件人");w=PlayerWindow(state["pid"])
    try:
        target=temp/"Receiver"/"重存.director";target.parent.mkdir()
        click(w,1017,28);picker(state["pid"],target);wait(target.is_file,"未另存")
        assert read(target)==final and digest(target.parent/"Models"/asset)==digest(models/asset)
    finally:close(state)
    write(out/"验收.json",dict(assemblySha256=digest(data/"Managed/Assembly-CSharp.dll"),originalFixture=str(fixture or ""),
        sourcePackageSha256=digest(package),checks=results,draftRollDegrees=112,persistedRollDegrees=45,
        cueIds=[first["id"],second["id"]],receiverDocumentEqual=True,receiverModelHash=digest(models/asset),
        independentCompanies=[private,receiver],reopened=str(target)))

if __name__=="__main__":
    verify(*[Path(v).resolve() for v in sys.argv[1:]])
