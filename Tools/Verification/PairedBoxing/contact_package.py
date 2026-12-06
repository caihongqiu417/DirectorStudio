"""用工作台打包近站位练习，复开后核实原始动捕、署名以及全段影片的像素。"""
import argparse
import ctypes
import json
from pathlib import Path
import shutil
import subprocess
import sys
import time

from contact_film import render_take
from contact_window import click,close,start

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"CombatStage"))
from settle_package import choose,source_members
from settle_ab import sha


def pack(player,folder,upstream):
    out=folder.parent
    doc=json.loads((folder/"靠近-工作台走位.director").read_text("utf-8-sig"))
    # 表演、机位、技能均为工作台保存的数据。补上公开练习的题名和站位修改说明。
    doc["title"]="同期拳击 · 交锋与换位"
    doc["publication"]["notes"].append(dict(name="本次排演的站位与交锋",
        text="从 InHAC 2PB 两人同期排演开始，保留两条身体动作。将 Sintel 整条走位沿世界坐标 X 移 −0.22 米、Z 移 −0.50 米，在第 11 至 17 帧按手部与身体表面检查接触。第 14 帧命中产生月弧碎光。用「平移整条走位」改站位即可排出落空。需要支持「沿用演员表演 · 加交锋」的客户端。"))
    source=folder/"交锋与换位-发行.director"
    source.write_text(json.dumps(doc,ensure_ascii=False),"utf-8")
    default=folder/(doc["title"]+".directorpack")
    asset=out/"Paired-Contact-Rehearsal.directorpack"
    docs=ctypes.create_unicode_buffer(1024)
    if ctypes.windll.shell32.SHGetFolderPathW(0,5,0,0,docs):raise OSError("找不到 Windows 文档目录")
    opened=Path(docs.value)/"导演片场/打开的作品"
    before=set(opened.glob(asset.stem+"-*"))
    run,win=start(player,source,out/"近位作品打包.log")
    try:
        click(win,240,26);time.sleep(.8);click(win,941,28)
        if not asset.exists():
            if not default.exists():
                click(win,1140,494);choose(run,"打包可编辑作品")
                end=time.monotonic()+160
                while not default.is_file() and time.monotonic()<end:time.sleep(.4)
            shutil.copyfile(default,asset)
        entries,project=source_members(asset);old,_=source_members(upstream)
        assert doc==project
        for key,value in old.items():
            if key.startswith(("Models/","Motions/","Credits/")):assert entries[key]==value,key
        assert len([k for k in entries if k.endswith(".bvh")])==4
        assert any(n["name"].endswith("GPL v3 全文") and len(n["text"])>35000 for n in project["publication"]["notes"])
        assert all(r["useActorPerformance"] for r in project["combatCues"])
        time.sleep(1);click(win,1140,533);choose(run,"打开可编辑作品包",asset)
        end=time.monotonic()+160;unpacked=None
        while time.monotonic()<end:
            for directory in set(opened.glob(asset.stem+"-*"))-before:
                if all((directory/k).is_file() for k in entries) and all(sha(directory/k)==v for k,v in entries.items()):
                    unpacked=directory;break
            if unpacked:break
            time.sleep(.5)
        if unpacked is None:raise TimeoutError("工作台未完整复开作品包")
        time.sleep(8);win.capture(out/"近位作品包复开.png")
    finally:
        close(run,win)
    reference=out/"靠近-工作台走位.mp4"
    reopened=out/"近位作品包回放.mp4"
    render_take(player,unpacked/"project.director",reopened)
    def rgb(file):
        return subprocess.check_output(["ffmpeg","-v","error","-i",file,"-map","0:v:0","-pix_fmt","rgb24",
            "-f","hash","-hash","sha256","-"],text=True).strip().split("=")[1]
    assert rgb(reopened)==rgb(reference)
    receipt=dict(sha256=sha(asset),bytes=asset.stat().st_size,upstream=sha(upstream),rawRGB24=rgb(reopened),
                 reopened=str(unpacked),members=entries)
    (out/"近位作品包核验.json").write_text(json.dumps(receipt,ensure_ascii=False,indent=2),"utf-8")
    print(asset,receipt["sha256"],receipt["bytes"],flush=True)


if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    for name in ["player","folder","upstream"]:p.add_argument(name,type=Path)
    args=p.parse_args();pack(args.player.resolve(),args.folder.resolve(),args.upstream.resolve())
