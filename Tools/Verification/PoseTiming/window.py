"""在独立 Windows 缓存中创建两个关节的导演工程，操作真正的姿势曲线面板。"""
import hashlib
import json
from copy import deepcopy
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
from uuid import uuid4
from zipfile import ZipFile
from PIL import Image, ImageChops

root=Path(__file__).resolve().parents[3]
sys.path.insert(0,str(root/"Tools/Verification/DialogueScript"))
from verify_player import click,close,digest,read,start


def xyz(x,y,z):
    return dict(x=x,y=y,z=z)


def new_scene():
    pose=dict(id=uuid4().hex,name="转身抬手",start=7,fadeIn=10,hold=6,fadeOut=9,weight=1,
              joints=[dict(joint="RightUpperArm",degrees=xyz(-20,25,-38)),
                      dict(joint="Chest",degrees=xyz(0,25,-5))])
    return dict(version=1,title="排练室",fps=25,duration=50,actors=[dict(id=uuid4().hex,name="演员",asset="HarborScholar",
        position=xyz(0,0,0),yaw=0,path=[],actions=[dict(clip="Idle",start=0,length=50,speed=.72)],face=[],poses=[pose])],
        shots=[dict(id=uuid4().hex,name="观察机位",start=0,keys=[dict(frame=0,position=xyz(.1,1.42,2.4),
        aim=xyz(0,1.18,0),focal=43,focus=2.4,aperture=8)])],stage=dict(set="Studio"))


def row_differences(image):
    """只比较三部监看器的摄影画幅，裁掉边框、帧号和按钮。"""
    counts=[]
    with Image.open(image) as shot:
        for x in (26,443,859):
            a=shot.crop((x,133,x+392,351)).convert("RGB")
            b=shot.crop((x,494,x+392,712)).convert("RGB")
            r,g,b=ImageChops.difference(a,b).split()
            counts.append(sum(ImageChops.lighter(ImageChops.lighter(r,g),b).histogram()[13:]))
    return counts


def main():
    source=Path(sys.argv[1]).resolve()
    evidence=Path(sys.argv[2]).resolve()
    evidence.mkdir(exist_ok=True,parents=True)
    work=Path(tempfile.mkdtemp(prefix="DirectorJointCurve-"))
    game=work/"player"
    if source.suffix.lower()==".zip":
        with ZipFile(source) as archive:
            archive.extractall(game)
            with archive.open("DirectorStudio_Data/Managed/Assembly-CSharp.dll") as binary:
                original_hash=hashlib.file_digest(binary,"sha256").hexdigest()
        exe=game/"DirectorStudio.exe"
    else:
        shutil.copytree(source.parent,game)
        original_hash=digest(source.parent/"DirectorStudio_Data/Managed/Assembly-CSharp.dll")
        exe=game/source.name
    data=game/"DirectorStudio_Data"
    cfg=data/"globalgamemanagers"
    name="DirPose"+uuid4().hex[:8]
    old=cfg.read_bytes()
    assert len(name)==len("Director Studio") and old.count(b"Director Studio")==1
    cfg.write_bytes(old.replace(b"Director Studio",name.encode("ascii")))
    (data/"app.info").write_text(name+"\n导演片场\n","utf8")
    project=work/"排练室.director"
    project.write_text(json.dumps(new_scene(),ensure_ascii=False),"utf8")
    assembly=digest(data/"Managed/Assembly-CSharp.dll")
    assert assembly==original_hash
    process,window=start(exe,project,evidence/"工作台.log")
    def drag(x,y,tx,ty):
        subprocess.run([sys.executable,str(root/"Tools/Verification/Wrist/window.py"),str(process.pid),
                        "drag",str(x),str(y),str(tx),str(ty)],check=True)
    try:
        click(window,943,29)
        baseline=read(project)
        click(window,500,783)
        click(window,1126,421)
        for _ in range(4):
            click(window,1189,341)
        click(window,1122,646)
        drag(1132,431,1140,412)
        click(window,481,656)
        click(window,1120,683)
        drag(1068,463,1077,485)
        click(window,943,29)
        authored=read(project)
        arm=authored["actors"][0]["poses"][0]["joints"][0]
        window.capture(evidence/"右臂曲线与胸椎.png")
        assert arm["delayFrames"]==4 and min(p["weight"] for p in arm["curve"])<0
        assert max(p["weight"] for p in arm["curve"])>1.2
        expected=deepcopy(baseline)
        expected["actors"][0]["poses"][0]["joints"][0].update(delayFrames=4,curve=arm["curve"])
        assert expected==authored,"编辑关节时连带修改了其他字段"
        click(window,575,656)
        click(window,1125,610)
        picture=evidence/"三帧表演对照.png"
        window.capture(picture)
        changes=row_differences(picture)
        assert min(changes)>0,changes
        click(window,1197,28)
        click(window,665,29)
        click(window,943,29)
        assert read(project)!=authored
        click(window,730,29)
        click(window,943,29)
        assert read(project)==authored
    finally:
        close(process,window)
    process,window=start(exe,project,evidence/"复开.log")
    try:
        click(window,500,783)
        click(window,1126,421)
        window.capture(evidence/"复开姿势曲线.png")
        click(window,943,29)
        assert read(project)==authored
    finally:
        close(process,window)
    shutil.copyfile(project,evidence/"独立排练室.director")
    note=dict(program=str(source),assemblySha256=assembly,projectSha256=digest(project),
              fps=authored["fps"],arm=arm,frames=[18,20,22],changedPixels=changes,undoRedoAndReopen=True)
    (evidence/"正式窗口复核.json").write_text(json.dumps(note,ensure_ascii=False,indent=2),"utf8")
    print(json.dumps(note,ensure_ascii=False))


if __name__=="__main__":
    main()
