"""正式窗口导出 Shino 面捕作品包，第一次运行的另一份 LocalLow 中重开、另存与核验。"""
import argparse
import json
import os
from pathlib import Path
import shutil
import sys
import tempfile
import time
import zipfile

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"Mocap"))
from player_import import PlayerWindow, click, close, company, digest, launch, picker, read, wait, write


def run(stock,out):
    source=out/"开箱练习/FaceRecordingStudy.director";directory=source.parent
    original=read(source);curves=original["actors"][0]["faceCurves"]
    hashes={span["sourceHash"] for curve in curves for span in curve["spans"]}
    assert len(hashes)==1
    sha=next(iter(hashes));resource="FaceCapture/"+sha+".csv"
    pack=directory/"镜前练习-左右眼与开口.directorpack"
    if pack.exists():raise FileExistsError("输出目录已有同名作品包 "+str(pack))
    temp=Path(tempfile.mkdtemp(prefix="Face09Package-"))
    folder=temp/"Player";shutil.copytree(stock.parent,folder)
    data=folder/"DirectorStudio_Data";assembly="DirectorStudio_Data/Managed/Assembly-CSharp.dll"
    assert digest(stock)==digest(folder/stock.name) and digest(stock.parent/assembly)==digest(folder/assembly)
    private="DirFace"+os.urandom(4).hex();company(data,"Director Studio",private)
    state=dict(exe=str(folder/stock.name),tmp=str(temp))
    launch(state,source,"sender")
    try:
        win=PlayerWindow(state["pid"]);click(win,260,30);click(win,1120,494);picker(state["pid"],pack)
        wait(pack.exists,"发送端未生成包",60)
    finally:close(state)
    with zipfile.ZipFile(pack) as z:
        assert z.testzip() is None
        files=z.namelist();doc=json.loads(z.read("project.director"))
        assert original["actors"][0]["faceCurves"]==doc["actors"][0]["faceCurves"]
        assert z.read(resource)==(directory/resource).read_bytes()
        license_data=z.read("Credits/作者附录-001.txt").decode("utf-8-sig")
        assert "MIT License" in license_data and "Alexandre Donciu-Julin" in license_data
        assert "16:57:18:37.738" in z.read("Credits/作者附录-002.txt").decode("utf8")
    another="DirFace"+os.urandom(4).hex()
    empty=Path(os.environ["USERPROFILE"])/"AppData/LocalLow"/another
    assert not empty.exists()
    company(data,private,another)
    launch(state,pack,"receiver")
    try:
        win=PlayerWindow(state["pid"])
        cache=empty/"导演片场/面捕缓存"/(sha+".csv")
        wait(cache.exists,"独立接收端尚未载入源录制")
        recovered=out/"作品包接收端/FaceRecordingStudy.director";recovered.parent.mkdir(exist_ok=True)
        click(win,1017,29);picker(state["pid"],recovered);wait(recovered.exists,"接收方尚未另存",60)
        assert doc==read(recovered)
        assert sha==digest(cache)==digest(recovered.parent/resource)
        click(win,round(292+700*105.5/doc["duration"]),656);time.sleep(.8)
        win.capture(out/"作品包接收端/工作台实拍.png")
    finally:close(state)
    write(out/"正式作品包重开.json",dict(pack=str(pack),bytes=pack.stat().st_size,sha256=digest(pack),entries=files,
          targetProgram=str(stock),exeSha256=digest(stock),assemblySha256=digest(stock.parent/assembly),originalSource=resource,
          originalShaEqualsArchiveCacheAndSave=True,fullSavedDocumentEqualsPack=True,isolatedReceiverBeganEmpty=True,receiverProfile=another,
          receivedFile=str(recovered),actor=doc["actors"][0]["asset"],targets=[c["target"] for c in curves],license=license_data))


if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("player",type=Path);p.add_argument("out",type=Path)
    a=p.parse_args();run(a.player.resolve(),a.out.resolve())
