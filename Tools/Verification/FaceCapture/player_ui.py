"""Run a private 1280×800 D3D11 Player. Use a fresh output folder for each case.

python Tools/Verification/FaceCapture/player_ui.py setup <Player.exe> <input.director|empty> <capture.csv> <output-folder>
python Tools/Verification/FaceCapture/player_ui.py <operation> <output-folder> [arguments]
For the shipped 288-row face exercise: setup with 'empty', then run 'exercise'.
"""
import csv,os,shutil,sys,tempfile,time
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"Mocap"))
from player_import import PlayerWindow,click,close,company,digest,field,launch,picker,read,wait,write

def setup(exe,project,csv,out):
    out.mkdir(parents=True,exist_ok=False);temp=Path(tempfile.mkdtemp(prefix="DirectorFace09-"))
    player=temp/"Player";shutil.copytree(exe.parent,player);data=player/"DirectorStudio_Data"
    private="DirFace"+os.urandom(4).hex();company(data,"Director Studio",private)
    source=temp/"作品"/"面部表演.director";source.parent.mkdir()
    if project=="empty":
        write(source,dict(version=1,title="面部表演练习",fps=24,duration=48,actors=[],props=[],shots=[],dialogue=[],stage=dict(set="Studio",weather="Clear",intensity=1,hour=12)))
    else:
        original=Path(project);shutil.copy2(original,source)
        for name in ("Models","Motions","Media","LookMedia","FaceCapture"):
            if (original.parent/name).is_dir():shutil.copytree(original.parent/name,source.parent/name)
    st=dict(exe=str(player/exe.name),tmp=str(temp),company=private,source=str(source),csv=str(csv),inputProject=project,
            assembly=digest(data/"Managed/Assembly-CSharp.dll"),sourceHash=digest(csv))
    launch(st,source,"作者");write(out/"session.json",st)
    win=PlayerWindow(st["pid"]);win.capture(out/"初始工程.png")
    if project=="empty":click(win,97,320);click(win,641,438)
    click(win,97,359);click(win,1182,166);win.capture(out/"表情入口.png")

def saved(w,st,out,name):
    click(w,943,28)
    doc=read(st["source"])
    write(out/(name+".json"),doc)
    return doc

def open_csv(w,st):
    click(w,1126,239);picker(st["pid"],st["csv"]);time.sleep(.7)

def bind_jaw(w,out):
    click(w,1158,358);click(w,1030,493);click(w,968,615)
    field(w,1050,669,"","Fcl_MTH_A")
    click(w,1040,708);w.capture(out/"手选张口峰值.png")
    click(w,1060,712)

def exercise(w,st,out,open_picker=True):
    if open_picker:open_csv(w,st)
    bind_jaw(w,out)
    # 同一文件按行重读，再回到录制时钟；手工选的第三条映射仍应被写入。
    click(w,1160,697);time.sleep(.4)
    w.capture(out/"按行读取60fps.png")
    click(w,962,697);time.sleep(.4)
    field(w,963,450,"0","52")
    field(w,1150,450,"287","131")
    field(w,963,591,"0","17")
    field(w,1150,591,"","53")
    click(w,949,538)
    w.capture(out/"裁切源与作品帧.png")
    draft=saved(w,st,out,"试演暂存")
    assert len(draft["actors"])==1 and not draft["actors"][0]["faceCurves"]
    click(w,1050,657);accepted=saved(w,st,out,"确认")
    click(w,668,29);undo=saved(w,st,out,"撤销")
    click(w,734,29);redo=saved(w,st,out,"重做")
    assert draft==undo and accepted==redo and accepted["duration"]==54
    curves=accepted["actors"][0]["faceCurves"]
    assert len(curves)==3
    spans=[c["spans"][0] for c in curves]
    assert {s["sourceColumn"] for s in spans}=={"EyeBlinkLeft","EyeBlinkRight","JawOpen"}
    assert len({s["takeId"] for s in spans})==1 and spans[0]["takeId"]
    source_hash=st["sourceHash"]
    with open(st["csv"],encoding="utf-8-sig",newline="") as f:rows=list(csv.DictReader(f))
    for s in spans:
        assert (s["sourceFirst"],s["sourceLast"],s["start"],s["end"])==(52,131,17,53)
        assert s["sourceHash"]==source_hash and s["sourceTimecode"] and s["sourceFps"]==60
        assert [k["frame"] for k in s["keys"]]==list(range(17,54))
        assert abs(s["keys"][0]["value"]-float(rows[52][s["sourceColumn"]]))<1e-6
    media=Path(st["source"]).parent/"FaceCapture"/(source_hash+".csv")
    assert digest(media)==source_hash
    shutil.copy2(st["source"],out/"裁切眼口表演.director")
    (out/"FaceCapture").mkdir(exist_ok=True);shutil.copy2(media,out/"FaceCapture"/media.name)
    w.capture(out/"重做后的表情轨.png")
    summary=dict(assembly=st["assembly"],csvSha256=source_hash,sourceRows=[52,131],timeBase=60,projectFps=24,
        projectFrames=[17,53],framesPerChannel=37,channels={s["sourceColumn"]:s["keys"][0]["value"] for s in spans},
        actor=accepted["actors"][0]["name"],takeId=spans[0]["takeId"],unconfirmedCurves=0,oneUndoEqualsPreImport=True,
        oneRedoEqualsCommitted=True,originalCsvCopied=digest(out/"FaceCapture"/media.name)==source_hash)
    write(out/"窗口复核.json",summary)
    print(summary)

def reopen(st,out):
    close(st)
    data=Path(st["exe"]).parent/"DirectorStudio_Data"
    receiver="DirFace"+os.urandom(4).hex()
    company(data,st["company"],receiver)
    st["company"]=receiver
    opened=out/"裁切眼口表演.director"
    launch(st,opened,"独立接收端");write(out/"session.json",st)
    w=PlayerWindow(st["pid"])
    click(w,98,359);click(w,1182,166);click(w,1126,279)
    w.capture(out/"独立重开与局部改演.png")
    target=Path(st["tmp"])/"独立接收端.director"
    click(w,1018,29);picker(st["pid"],target);wait(target.is_file,"另存失败")
    assert read(target)==read(opened)
    original=target.parent/"FaceCapture"/(st["sourceHash"]+".csv")
    assert digest(original)==st["sourceHash"]
    summary=read(out/"窗口复核.json")
    summary.pop("originalCsvReopened",None)
    summary.update(coldProjectReopenedExact=True,originalCsvReopenedEqualsSource=True)
    write(out/"窗口复核.json",summary)
    close(st)

if __name__=="__main__":
    action=sys.argv[1]
    if action=="setup":
        setup(Path(sys.argv[2]).resolve(),sys.argv[3],Path(sys.argv[4]).resolve(),Path(sys.argv[5]).resolve());sys.exit()
    out=Path(sys.argv[2]).resolve();state=read(out/"session.json");w=PlayerWindow(state["pid"]);args=sys.argv[3:]
    if action=="exercise":exercise(w,state,out,not args or args[0]!="already-open")
    elif action=="click":
        for i in range(0,len(args),2):click(w,int(args[i]),int(args[i+1]))
    elif action=="field":field(w,int(args[0]),int(args[1]),args[2],args[3])
    elif action=="snap":w.capture(out/(args[0]+".png"))
    elif action=="reopen":reopen(state,out)
    elif action=="import":picker(state["pid"],args[0] if args else state["csv"])
    elif action=="save":
        click(w,943,28);time.sleep(.3);write(out/(args[0]+".json"),read(state["source"]))
    elif action=="pack":
        result=out/(args[0]+".directorpack");picker(state["pid"],result);wait(result.is_file,"作品包未写出")
    elif action=="close":close(state)
