"""Use the shipping Windows UI to pack the rehearsal, then open and Save As from an initially empty receiver profile."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import sys
import tempfile
import time
import zipfile
from make_study import ROOT,TITLE

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"Mocap"))
from compass_package import compare_fields, example_files
from player_import import PlayerWindow, click, close, company, digest, launch, picker, read, wait, write

def name():
    return "DirLine"+os.urandom(4).hex()

def run(stock,source,out):
    out.mkdir(parents=True,exist_ok=True)
    pack=out/(TITLE+".directorpack")
    if pack.exists():raise FileExistsError(f"请选择未有作品包的收录目录 {pack}")
    temp=Path(tempfile.mkdtemp(prefix="DirectorEyelinePackage-"))
    folder=temp/"Player";shutil.copytree(stock.parent,folder)
    data=folder/"DirectorStudio_Data"
    assembly=Path("DirectorStudio_Data/Managed/Assembly-CSharp.dll")
    assert digest(stock)==digest(folder/stock.name) and digest(stock.parent/assembly)==digest(folder/assembly)
    sender=name();company(data,"Director Studio",sender)
    state=dict(exe=str(folder/stock.name),tmp=str(temp))
    project=read(source)
    launch(state,source,"sender")
    try:
        win=PlayerWindow(state["pid"])
        click(win,260,30);click(win,1120,494);picker(state["pid"],pack)
        wait(pack.exists,"工作台还未写出作品包",60)
    finally:close(state)
    refs=example_files(project)
    with zipfile.ZipFile(pack) as z:
        assert z.testzip() is None
        packed=json.loads(z.read("project.director"))
        for k in ("actors","shots","props","contacts","handoffs","publication","importedMotions"):
            compare_fields(project[k],packed[k],k)
        credits=z.read("作品说明.txt").decode("utf-8-sig")
        assert all(s in credits for s in ("pixiv","CC0","递出","罗盘","可随工程复制"))
        hashes={r:digest(source.parent/r) for r in refs}
        for r in refs:assert hashlib.sha256(z.read(r)).hexdigest()==hashes[r]
        entries=z.namelist()
    receiving=name()
    profile=Path(os.environ["USERPROFILE"])/"AppData/LocalLow"/receiving
    assert not profile.exists()
    company(data,sender,receiving)
    launch(state,pack,"receiver")
    receiver=out/"接收端";receiver.mkdir(exist_ok=True)
    result=receiver/(TITLE+".director")
    try:
        win=PlayerWindow(state["pid"])
        model=next(r for r in refs if r.startswith("Models/"))
        motion=next(r for r in refs if r.startswith("Motions/"))
        model_cache=profile/"导演片场/模型缓存"/Path(model).name
        motion_cache=profile/"导演片场/动作缓存"/Path(motion).name
        wait(motion_cache.is_file,"接收端尚未读完动作")
        click(win,1017,29);picker(state["pid"],result)
        wait(result.exists,"接收端尚未另存工程",60)
        assert read(result)==packed
        assert digest(model_cache)==hashes[model] and digest(motion_cache)==hashes[motion]
        assert all(digest(receiver/r)==h for r,h in hashes.items())
        click(win,round(292+700*(106.5)/packed["duration"]),656);time.sleep(.8)
        win.capture(receiver/"工作台.png")
    finally:close(state)
    shutil.copyfile(source.parent/"练习来源与许可.txt",out/"渡口回望·来源与许可.txt")
    write(out/"作品包冷缓存复开.json",dict(program=str(stock),assemblySha256=digest(stock.parent/assembly),
        exeSha256=digest(stock),packageSha256=digest(pack),packageBytes=pack.stat().st_size,entries=entries,
        senderProfile=sender,receiverProfile=receiving,receiverStartedEmpty=True,openedDocumentEqualsPack=True,
        modelAndMotionMatchReceiverCache=True,media=hashes,receivedProject=str(result),gaze=[a["gaze"] for a in packed["actors"]]))
    print(pack, digest(pack))

if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("player",type=Path)
    p.add_argument("--source",type=Path,default=ROOT/f"Evidence/Eyeline10/作者工程/{TITLE}.director")
    p.add_argument("--out",type=Path,default=ROOT/"Evidence/Eyeline10/可编辑练习")
    a=p.parse_args();run(a.player.resolve(),a.source.resolve(),a.out.resolve())
