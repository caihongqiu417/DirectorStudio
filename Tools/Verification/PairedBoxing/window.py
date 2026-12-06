"""用空演员轨、两条已导入的工程动捕，从正常 Windows 按钮排入并复开双人表演。"""
import argparse
import json
import math
import os
from pathlib import Path
import re
import runpy
import subprocess
import tempfile
import time

import numpy as np
from PIL import Image


def load(path):
    return json.loads(path.read_text("utf-8-sig"))


def probe_player(root, player, work, revision, desk):
    unity = Path("D:/ProgramFiles/Unity6.2/Editor/Data")
    source = root / "Tools/Verification/RealPerformanceExample/ExampleWindowProbe.cs"
    exe = desk["lib"]["private_player"](player,work,unity,source,revision=revision)
    response = work/"timing.rsp"
    rsp = response.read_text("utf8")
    for name,needle,addition in [
        ("DirectorWorkbench","=> m_Skin.Hit(r,text,selected,primary,tip);",
         "{ ExampleWindowProbe.Seen(r,text); return m_Skin.Hit(r,text,selected,primary,tip); }"),
        ("DirectorWorkbench.Inspector","string before=S(k,value);",
         'ExampleWindowProbe.Seen(new Rect(r.x,r.y+17,r.width,r.height-17),"field:"+k);string before=S(k,value);')
    ]:
        original=work/"revision/Assets/Runtime"/(name+".cs")
        content=original.read_text("utf-8-sig");assert content.count(needle)==1
        content=content.replace(needle,addition).replace('GUI.Label(r,s??"",style??m_Skin.Label);',
            'ExampleWindowProbe.Seen(r,"label:"+s);GUI.Label(r,s??"",style??m_Skin.Label);')
        replacement=work/(name+".cs");replacement.write_text(content,"utf8")
        assert original.as_posix() in rsp
        rsp=rsp.replace(original.as_posix(),replacement.as_posix())
    response.write_text(rsp,"utf8")
    subprocess.run([unity/"NetCoreRuntime/dotnet.exe",unity/"DotNetSdkRoslyn/csc.dll","@"+str(response)],
                   cwd=root,check=True,stdout=subprocess.DEVNULL)
    # 单独的 Unity 公司名隔离测试草稿。其余发行资源仍来自同一个已冻结的播放器。
    data=exe.parent/"DirectorStudio_Data"; config=data/"globalgamemanagers"
    before=b"Director Studio";company=b"PairStageDesk08";assert len(before)==len(company)
    config.write_bytes(config.read_bytes().replace(before,company))
    (data/"app.info").write_text(company.decode()+"\n导演片场\n","utf8")
    return exe


def source_geometry(folder):
    """独立解出原件首帧的双髋间距、双腿方向；以第一位演员的舞台朝向为参考。"""
    def rotation(axis,angle):
        c=math.cos(math.radians(angle));s=math.sin(math.radians(angle))
        if axis=="Z":return np.array([[c,-s,0],[s,c,0],[0,0,1]])
        if axis=="X":return np.array([[1,0,0],[0,c,-s],[0,s,c]])
        return np.array([[c,0,s],[0,1,0],[-s,0,c]])
    reflected=np.array([1,1,-1]);heads=[];positions=[]
    for side in ["C0","C1"]:
        hierarchy,data=(folder/("32_"+side+".bvh")).read_text().split("MOTION")
        frame=list(map(float,data.strip().splitlines()[2].split()))
        positions.append(np.array(frame[:3])*reflected*.01)
        left,right=[np.fromstring(re.search(r"JOINT "+joint+r"\s*\{\s*OFFSET ([^\r\n]+)",hierarchy)[1],sep=" ")
                    for joint in ["LeftUpLeg","RightUpLeg"]]
        r=rotation("Z",frame[3])@rotation("X",frame[4])@rotation("Y",frame[5])
        across=(r@(right-left))*reflected
        forward=np.cross(across,[0,1,0])
        heads.append(math.degrees(math.atan2(forward[0],forward[2])))
    displacement=positions[1]-positions[0]
    gap=float(np.linalg.norm(displacement[[0,2]]))
    return gap,(heads[1]-heads[0]+180)%360-180,heads[0],displacement


def check_world_positions(doc,matched,source_heading,source_displacement):
    actors=doc["actors"];first=[a["path"][0] for a in actors]
    original=np.array([actors[0]["position"][k] for k in ("x","z")])
    yaw=math.radians(actors[0]["yaw"]-source_heading)
    rot=np.array([[math.cos(yaw),math.sin(yaw)],[-math.sin(yaw),math.cos(yaw)]])
    other=(original+rot@source_displacement[[0,2]] if matched else
           np.array([actors[1]["position"][k] for k in ("x","z")]))
    reached=np.array([[key["position"][k] for k in ("x","z")] for key in first])
    error=float(np.max(np.linalg.norm(reached-np.array([original,other]),axis=1))*1000)
    assert error<.1 and abs((first[0]["yaw"]-actors[0]["yaw"]+180)%360-180)<.001,(reached,other)
    return {"firstXZM":reached.tolist(),"expectedOtherXZM":other.tolist(),"maxPositionErrorMM":error}


def picture(win,path):
    png=path.with_suffix(".png");win.capture(png)
    with Image.open(png) as image:image.convert("RGB").save(path,quality=91)


def run_case(exe,desk,source,out,restore,reopen=False):
    label=("厘米还原" if restore else "保留站位")+("复开" if reopen else "排演")
    report=out/(label+"-window.json")
    os.environ["DIRECTOR_EXAMPLE_WINDOW"]=str(report)
    proc,win=desk["start"](exe,source,out/(label+".log"));d=desk["Desk"](win,report)
    steps=[]
    def press(label,scrolled=False):
        (d.select if scrolled else d.hit)(label);steps.append(label)
    try:
        if reopen:
            got=d.await_doc(lambda doc:len(doc["actors"])==2 and all(a.get("actions") for a in doc["actors"]))
            return {k:got[k] for k in ("actors","duration")}
        cast=d.doc()["actors"];assert len(cast)==2 and all(not a["actions"] and not a["path"] for a in cast)
        press("片场");press(cast[0]["name"]);press("表演");press("双人同期动捕",True)
        press("来源 · 同步录制片库",True)
        expected=["label:进身 · 片场","label:闪避与回应 · 片场","两人起点 · 保留片场站位"]
        for _ in range(100):
            if all(d.rows(key) for key in expected):break
            time.sleep(.1)
        assert all(d.rows(key) for key in expected),[i["label"] for i in d.boxes()]
        if restore:
            press("两人起点 · 保留片场站位",True)
            for _ in range(100):
                if d.rows("label:厘米"):break
                time.sleep(.1)
            assert d.rows("label:录制单位") and d.rows("label:厘米")
            # 单位使用同一行的左右箭头，实际切到米，再由左箭头选回厘米。
            for arrow,wanted in [("›","米"),("‹","厘米")]:
                for _ in range(40):
                    row=d.rows("label:"+("厘米" if wanted=="米" else "米"))[0]
                    if 150<row["y"]<745:break
                    d.scroll(1 if row["y"]>745 else -1)
                options=[i for i in d.rows(arrow) if abs(i["y"]-row["y"])<3]
                assert len(options)==1,(row,options)
                desk["click"](d.win,round(options[0]["x"]),round(options[0]["y"]))
                for _ in range(100):
                    if d.rows("label:"+wanted):break
                    time.sleep(.1)
                assert d.rows("label:"+wanted)
                steps.append("录制单位 · "+wanted)
            picture(win,out/"两人起点与厘米.jpg")
            # 该选项展开后，排入按钮在 1280×800 属性面板下边缘以外。点击滚动条轨道向下翻页。
            if d.rows("在当前帧给两人排入表演")[0]["y"]>760:
                desk["click"](win,1261,780)
                time.sleep(.4)
        press("在当前帧给两人排入表演",True)
        d.await_doc(lambda doc:all(len(a.get("actions",[]))==1 for a in doc["actors"]))
        press("保存")
        for _ in range(80):
            doc=load(source)
            if all(len(a.get("actions",[]))==1 for a in doc["actors"]):break
            time.sleep(.2)
        assert all(len(a["actions"])==1 and a["actions"][0]["length"]==41 and a["path"] for a in doc["actors"])
        return steps
    except BaseException:
        picture(win,out/(label+"-诊断.jpg"))
        print("控件",[(i["label"],round(i["y"])) for i in d.boxes() if 0<i["y"]<820][-140:],flush=True)
        raise
    finally:desk["close"](proc,win)


def main():
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--repo",type=Path,required=True,help="带 Library/Bee 的 Unity 仓库")
    cli.add_argument("--player",type=Path,required=True);cli.add_argument("--out",type=Path,required=True)
    cli.add_argument("--revision",default="7c53899")
    cli.add_argument("--mode",choices=["both","keep","match"],default="both")
    args=cli.parse_args();root=args.repo.resolve();out=args.out.resolve();out.mkdir(parents=True,exist_ok=True)
    boxer=runpy.run_path(str(root/"Tools/Verification/PairedBoxing/verify.py"))
    desk=runpy.run_path(str(root/"Tools/Verification/RealPerformanceExample/window.py"))
    fixture,_=boxer["prepare"](out);take=load(out/"take.json")
    doc=load(fixture);doc["importedMotions"]=[take["a"],take["b"]]
    expected_gap,relative,heading,offset=source_geometry(root/"Tools/Verification/PairedBoxing/Upstream")
    results={"revision":args.revision,"sourceGapM":expected_gap,"sourceRelativeYaw":relative,"cases":[]}
    modes={"both":[False,True],"keep":[False],"match":[True]}[args.mode]
    receipt=out/"窗口排演.json"
    if args.mode!="both" and receipt.exists():
        previous=load(receipt)
        if previous["revision"]==args.revision:
            results["cases"]=[case for case in previous["cases"] if case["restore"] not in modes]
    with tempfile.TemporaryDirectory(prefix="pair-stage-window-") as tmp:
        exe=probe_player(root,args.player.resolve(),Path(tmp),args.revision,desk)
        for restore in modes:
            path=out/(("厘米还原" if restore else "保留站位")+".director")
            path.write_text(json.dumps(doc,ensure_ascii=False),"utf8")
            steps=run_case(exe,desk,path,out,restore)
            saved=load(path);actors=saved["actors"];first=[a["path"][0] for a in actors]
            assert [a["actions"][0]["clip"] for a in actors]==[take["a"]["asset"],take["b"]["asset"]]
            gap=math.hypot(*[first[1]["position"][k]-first[0]["position"][k] for k in ("x","z")])
            yaw=[k["yaw"] for k in first];angle=(yaw[1]-yaw[0]+180)%360-180
            assert abs(gap-(expected_gap if restore else 1.6))<.0001,(gap,expected_gap)
            assert abs((angle-(relative if restore else 180)+180)%360-180)<.02,(yaw,angle,relative)
            again=run_case(exe,desk,path,out,restore,True)
            assert again=={k:saved[k] for k in again}
            results["cases"].append(dict(restore=restore,steps=steps,gapM=gap,yaws=yaw,relativeYaw=angle,
                keys=[len(a["path"]) for a in actors],duration=saved["duration"],reopened=True,
                **check_world_positions(saved,restore,heading,offset)))
            receipt.write_text(json.dumps(results,ensure_ascii=False,indent=2),"utf8")
            print(results["cases"][-1],flush=True)


if __name__=="__main__":main()
