"""Pack the authored Compass example with the shipping Windows UI, then open it in a fresh private profile."""
import hashlib
import json
import math
import os
from pathlib import Path
import shutil
import sys
import tempfile
import time
import zipfile

from player_import import PlayerWindow,click,close,company,digest,launch,picker,read,wait,write


def compare_fields(authored,loaded,path):
    if isinstance(authored,dict):
        for k,v in authored.items():
            assert k in loaded, path+"."+k
            compare_fields(v,loaded[k],path+"."+k)
    elif isinstance(authored,list):
        assert len(authored)==len(loaded), path
        for i,v in enumerate(authored):compare_fields(v,loaded[i],f"{path}[{i}]")
    elif isinstance(authored,float):
        assert math.isclose(authored,loaded,abs_tol=1e-6,rel_tol=1e-6),path
    else:
        assert authored==loaded,path


def example_files(doc):
    compass=next(p for p in doc["props"] if p["id"]=="compass")
    return sorted([doc["look"]["reference"],"Models/"+compass["asset"].split(":")[1]+".glb"]+
                  ["Motions/"+m["asset"].split(":")[1]+".bvh" for m in doc["importedMotions"]])


def run(exe,example,out):
    pack=out/"渡口的罗盘.directorpack"
    if pack.exists():raise ValueError("此作品包已经存在，请使用空目录复验。")
    out.mkdir(parents=True,exist_ok=True)
    temp=Path(tempfile.mkdtemp(prefix="DirectorCompass-"))
    player=temp/"Player"
    shutil.copytree(exe.parent,player)
    private="DirPack"+os.urandom(4).hex()
    data=player/"DirectorStudio_Data"
    company(data,"Director Studio",private)
    assembly=Path("DirectorStudio_Data/Managed/Assembly-CSharp.dll")
    assert digest(player/exe.name)==digest(exe) and digest(player/assembly)==digest(exe.parent/assembly)

    original=read(example);source_digest=digest(example);refs=example_files(original)
    source=temp/"供作者打开"/"渡口的罗盘.director"
    source.parent.mkdir()
    shutil.copyfile(example,source)
    for ref in refs:
        path=source.parent/ref;path.parent.mkdir(exist_ok=True)
        shutil.copyfile(example.parent/ref,path)
    state={"exe":str(player/exe.name),"tmp":str(temp)}
    launch(state,source,"author")
    try:
        win=PlayerWindow(state["pid"])
        click(win,260,30);click(win,1120,494);picker(state["pid"],pack)
        wait(pack.exists,"作者窗口未导出作品包",60)
    finally:
        close(state)
    assert source_digest==digest(example)==digest(source)
    with zipfile.ZipFile(pack) as archive:
        packed=json.loads(archive.read("project.director"))
        files=archive.namelist();hashes={}
        for ref in refs:
            authored=digest(example.parent/ref)
            assert hashlib.sha256(archive.read(ref)).hexdigest()==authored
            hashes[ref]={"sha256":authored,"bytes":len(archive.read(ref))}
        assert original["look"]["reference"]==packed["look"]["reference"]
        for group in ["actors","shots","contacts","handoffs","importedMotions","props"]:
            compare_fields(original[group],packed[group],group)
        assert original["importedMotions"][0]["credit"] in archive.read("作品说明.txt").decode("utf-8-sig")

    # 接收者不保留作者安装的素材缓存，只给此实例指定新用户的缓存根。
    receiver="DirPack"+os.urandom(4).hex()
    profile=Path(os.environ["USERPROFILE"])/"AppData/LocalLow"/receiver
    assert not profile.exists()
    company(data,private,receiver)
    launch(state,pack,"receiver")
    try:
        win=PlayerWindow(state["pid"])
        motion=next(s for s in refs if s.startswith("Motions/"));model=next(s for s in refs if s.startswith("Models/"))
        wait(lambda:(profile/"导演片场"/"动作缓存"/Path(motion).name).is_file(),"收件方未打开作品包")
        target=temp/"收件人另存"/"渡口的罗盘.director"
        target.parent.mkdir()
        click(win,1017,29);picker(state["pid"],target)
        wait(target.exists,"收件方尚未另存",60)
        received=read(target)
        assert received==packed,"另存后的可编辑工程发生变化"
        for ref in refs:assert digest(target.parent/ref)==hashes[ref]["sha256"]
        assert digest(profile/"导演片场"/"模型缓存"/Path(model).name)==hashes[model]["sha256"]
        assert digest(profile/"导演片场"/"动作缓存"/Path(motion).name)==hashes[motion]["sha256"]
        exchange=packed["handoffs"][0]
        # 1280×800 客户区，时间尺 x=292..992。点到交接帧的格子中央。
        x=round(292+700*(exchange["frame"]+.5)/packed["duration"])
        click(win,x,656);time.sleep(.6)
        win.capture(out/"收件端交接帧.png")
        tail=packed["shots"][-1]["keys"][-1]
        x=round(292+700*(tail["frame"]+.5)/packed["duration"])
        click(win,x,656);time.sleep(.6)
        win.capture(out/"收件端尾镜落点.png")
    finally:
        close(state)

    socket=next(s for p in packed["props"] if p["id"]==packed["contacts"][0]["target"] for s in p["sockets"])
    assert socket["id"]==packed["contacts"][0]["socket"] and exchange["separateGrips"]
    assert exchange["giverGripPose"]=="Hold" and exchange["receiverGripPose"]=="Pinch"
    compass=next(p for p in packed["props"] if p["id"]==exchange["prop"])
    sockets={s["id"]:s for s in compass["sockets"]}
    fingertips={key:sockets[exchange[key]] for key in ("giverThumbSocket","giverIndexSocket","receiverThumbSocket","receiverIndexSocket")}
    assert len({s["id"] for s in fingertips.values()})==4
    note={"source":str(example),"originalAndStagedSha256":source_digest,"sourceUnchangedAtEnd":digest(example)==source_digest,
          "program":str(exe),"exeSha256":digest(exe),"assemblySha256":digest(exe.parent/assembly),
          "isolatedAuthorCompany":private,"isolatedReceiverCompany":receiver,"receiverHadNoPersistentDataAtStart":True,
          "packedWith":"项目属性 → 作品文件 → 打包可编辑作品 → Windows 文件窗口",
          "openedWith":"独立 Player 以 .directorpack 启动 → 另存为",
          "package":str(pack),"sha256":digest(pack),"bytes":pack.stat().st_size,"zipEntries":files,"resources":hashes,
          "timeline":{"fps":packed["fps"],"frames":packed["duration"],"actors":[a["asset"] for a in packed["actors"]],
                      "shots":[[s["start"],s["name"]] for s in packed["shots"]],
                      "finalCameraKeyFrames":[k["frame"] for k in packed["shots"][-1]["keys"]],"lastCameraKey":tail},
          "handoff":exchange,"tableSocket":socket,"fingertipSockets":fingertips,"contact":packed["contacts"][0],"reference":packed["look"]["reference"],
          "sourceMotion":packed["importedMotions"],"openedCopy":str(target),"completeReopenedDocumentEqualsPack":True}
    write(out/"作品包异地复开.json",note)
    return note


if __name__=="__main__":
    result=run(*(Path(a).resolve() for a in sys.argv[1:4]))
    print(json.dumps({k:result[k] for k in ("sha256","bytes","timeline")},ensure_ascii=True))
