from pathlib import Path
import sys,subprocess,shutil,tempfile,json,hashlib
from uuid import uuid4
from zipfile import ZipFile
from copy import deepcopy
root=Path(__file__).resolve().parents[3]
sys.path.insert(0,str(root/"Tools/Verification/DialogueScript"))
from verify_player import start,click,close,digest,read
sys.path.insert(0,str(root/"Tools/Verification/PoseTiming"))
from window import row_differences

def prepare(source, scene):
    work=Path(tempfile.mkdtemp(prefix="DirFaceRehearsal-"))
    player=work/"player"
    if source.suffix.lower()==".zip":
        with ZipFile(source) as archive:
            archive.extractall(player)
            with archive.open("DirectorStudio_Data/Managed/Assembly-CSharp.dll") as dll:
                expected=hashlib.file_digest(dll,"sha256").hexdigest()
    else:
        shutil.copytree(source.parent,player)
        expected=digest(source.parent/"DirectorStudio_Data/Managed/Assembly-CSharp.dll")
    data=player/"DirectorStudio_Data"
    assert digest(data/"Managed/Assembly-CSharp.dll")==expected
    name="DirFace"+uuid4().hex[:8]
    cfg=data/"globalgamemanagers"
    raw=cfg.read_bytes()
    assert len(name)==len("Director Studio") and raw.count(b"Director Studio")==1
    cfg.write_bytes(raw.replace(b"Director Studio",name.encode("ascii")))
    (data/"app.info").write_text(name+"\n导演片场\n","utf8")
    project=work/"scene"/"FaceRecordingStudy.director"
    project.parent.mkdir()
    if scene.suffix==".directorpack":
        with ZipFile(scene) as bundle:
            files=bundle.namelist()
            project.write_bytes(bundle.read(next(x for x in files if x.endswith(".director"))))
            for path in files:
                if path.startswith("FaceCapture/"):bundle.extract(path,project.parent)
    else:
        shutil.copyfile(scene,project)
        shutil.copytree(scene.parent/"FaceCapture",project.parent/"FaceCapture")
    return player/"DirectorStudio.exe",project,expected

def drag(process,x,y,tx,ty):
    subprocess.run([sys.executable,str(root/"Tools/Verification/Wrist/window.py"),str(process.pid),
                    "drag",str(x),str(y),str(tx),str(ty)],check=True)

def main():
    source,scene,out=map(lambda p:Path(p).resolve(),sys.argv[1:4])
    out.mkdir(exist_ok=True,parents=True)
    exe,project,sha=prepare(source,scene)
    run,win=start(exe,project,out/"改演启动.log")
    def save():
        click(win,943,29)
        return read(project)

    def verify_move(before,after,indices,delta):
        expected=deepcopy(before)
        for i in indices:
            span=expected["actors"][0]["faceCurves"][i]["spans"][0]
            span["start"]+=delta
            span["end"]+=delta
            for key in span["keys"]:
                key["frame"]+=delta
        expected["duration"]=max(before["duration"],max(
            c["spans"][0]["end"]+1 for c in expected["actors"][0]["faceCurves"]))
        assert expected==after,"移动录制时改动了不相关的轨道或字段"

    try:
        baseline=save()
        click(win,575,783)
        win.capture(out/"局部入口.png")
        drag(run,1132,534,1151,601)
        win.capture(out/"局部曲线.png")
        authored=save()
        layers=authored["actors"][0]["faceCurves"]
        original=baseline["actors"][0]["faceCurves"][0]["spans"][0]
        span=layers[0]["spans"][0]
        assert span["sourceColumn"]=="EyeBlinkLeft"
        expected=deepcopy(baseline)
        expected["actors"][0]["faceCurves"][0]["spans"][0]["keys"]=span["keys"]
        assert expected==authored and original["keys"]!=span["keys"]
        outside=lambda s:[k for k in s["keys"] if not 69<k["frame"]<117]
        assert outside(original)==outside(span)
        at=lambda s,f:next(k["value"] for k in s["keys"] if k["frame"]==f)
        assert at(original,93)>.89 and at(span,97)<.32
        drag(run,1260,593,1260,749)
        click(win,1127,731)
        picture=out/"三帧特写对照.png"
        win.capture(picture)
        counts=row_differences(picture)
        assert min(counts)>100,counts
        click(win,1196,28)
        click(win,665,29)
        assert save()==baseline
        click(win,730,29)
        assert save()==authored

        # 这四条形态来自同一次录制，先整段平移，再单独移动一只眼。
        drag(run,520,786,551,786)
        group=save()
        verify_move(authored,group,range(4),10)
        click(win,665,29)
        assert save()==authored
        click(win,730,29)
        assert save()==group
        click(win,665,29)
        assert save()==authored
        click(win,575,786)
        click(win,1132,407)
        drag(run,520,786,551,786)
        single=save()
        verify_move(authored,single,[0],10)
        click(win,665,29)
        assert save()==authored
    finally:
        close(run,win)
    run,win=start(exe,project,out/"改演复开.log")
    try:
        click(win,587,786)
        win.capture(out/"复开左眼曲线.png")
        assert save()==authored
    finally:
        close(run,win)
    note=dict(program=str(source),assemblySha256=sha,projectSha256=digest(project),
              sourceHash=span["sourceHash"],target=layers[0]["target"],interval=[69,117],
              frameBefore=93,weightBefore=at(original,93),frameAfter=97,weightAfter=at(span,97),
              comparisonFrames=[95,97,99],changedPixelsAbove12=counts,groupShift=10,singleShift=10,
              undoRedoAndReopen=True)
    (out/"正式窗口复核.json").write_text(json.dumps(note,ensure_ascii=False,indent=2),"utf8")
    print(json.dumps(note,ensure_ascii=False),flush=True)

if __name__=="__main__":main()
