"""把工作台保存的作品与道具、动作一起打包，电影演员引用客户端随附的同版本资产。"""
import argparse
import hashlib
import json
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

tool=Path(__file__).resolve().parent
root=tool.parents[2]


def pack(directory,name):
    doc=json.loads((directory/(name+".director")).read_text("utf-8-sig"))
    files={}
    for actor in doc["actors"]:
        cast=actor["id"]
        source=root/"Assets/StreamingAssets/Casting"/cast/(cast+".glb")
        assert actor["asset"]=="castglb:"+hashlib.sha256(source.read_bytes()).hexdigest()
        actor["asset"]="casting:"+cast
        files["Credits/"+cast+".txt"]=(root/"Assets/StreamingAssets/Licenses"/(cast+".txt")).read_bytes()
    doc["importedCast"]=[]
    for prop in doc["props"]:
        key="Models/"+prop["asset"].split(":")[1]+".glb"
        files[key]=(directory/key).read_bytes()
    for motion in doc["importedMotions"]:
        key="Motions/"+motion["asset"].split(":")[1]+".bvh"
        files[key]=(directory/key).read_bytes()
    readme=(name+" · Einar 与 Sintel\n52 帧，24 fps。第 24 帧交接。选择场内的手中道具可改模型和双方握面。\n"+
            "电影演员从客户端随附的片库载入，署名及改编见 Credits。\n"+
            "黄铜罗盘和递出手势由导演片场示例制作者制作，允许随工程复制、修改及分发。青釉杯为 CC0 验证模型。")
    doc["title"]=name+" · 道具交接复拍"
    files["作品说明.txt"]=readme.encode("utf8")
    files["project.director"]=json.dumps(doc,ensure_ascii=False,indent=2).encode("utf8")
    files["package.sha256"]="".join(hashlib.sha256(data).hexdigest()+"  "+path+"\n"
                                    for path,data in files.items()).encode("utf8")
    target=tool/(name+"·双人交接.directorpack")
    with ZipFile(target,"w",ZIP_DEFLATED) as z:
        for path,data in files.items():z.writestr(path,data)
    with ZipFile(target) as z:
        assert z.testzip() is None and all(z.read(path)==data for path,data in files.items())


if __name__=="__main__":
    arg=argparse.ArgumentParser(description=__doc__)
    arg.add_argument("--out",default=root/"Evidence/PropRecast",type=Path)
    args=arg.parse_args()
    for name in ("罗盘","青釉杯"):pack(args.out,name)
