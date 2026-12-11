"""串行调用 Windows 客户端，从同一份 06 作品包核对接触后动作、落空、遮罩与源动作朝向。"""
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
from zipfile import ZipFile


HERE=Path(__file__).resolve().parent
FILES=("ActorMotionRetarget","StagePlayback.Combat","DirectorApp.Bvh","DirectorWorkbench.Inspector")

def build(repo,stock,revision,overlay,unity,temp,probe):
    runtime=temp/"source"
    archive=temp/"runtime.zip"
    folders=["Assets/Runtime","Assets/Art"]
    names=subprocess.check_output(["git","ls-tree","-r","--name-only",revision,*folders],cwd=repo,text=True).splitlines()
    names=[name for name in names if name.endswith(".cs")]
    subprocess.run(["git","archive","--format=zip","-o",archive,revision,*names],cwd=repo,check=True)
    with ZipFile(archive) as zipped:zipped.extractall(runtime)
    if overlay:
        for name in FILES:
            target = next((runtime / "Assets/Runtime").rglob(name + ".cs"))
            candidate = next((overlay / "Assets/Runtime").rglob(name + ".cs"))
            shutil.copyfile(candidate, target)
    entry = next((runtime / "Assets/Runtime").rglob("DirectorApp.cs"))
    text=entry.read_text("utf-8-sig")
    needle="Application.runInBackground = true;"
    assert text.count(needle)==1
    entry.write_text(text.replace(needle,f"gameObject.AddComponent<{probe.stem}>(); "+needle),"utf8")

    player=temp/"Player"
    shutil.copytree(stock.parent,player)
    response=max((repo/"Library/Bee/artifacts").glob("*P.dag/Assembly-CSharp.rsp"),key=lambda f:f.stat().st_mtime)
    options=[s for s in response.read_text("utf-8-sig").splitlines()
             if not s.startswith(("-out:","-refout:",'"Assets/Runtime/','"Assets/Art/'))]
    options.extend('"'+(runtime/name).as_posix()+'"' for name in names)
    options+=['"'+probe.as_posix()+'"','-out:"'+(player/"DirectorStudio_Data/Managed/Assembly-CSharp.dll").as_posix()+'"']
    rsp=temp/"check.rsp"
    rsp.write_text("\n".join(options),"utf8")
    subprocess.run([unity/"NetCoreRuntime/dotnet.exe",unity/"DotNetSdkRoslyn/csc.dll","@"+str(rsp)],cwd=repo,check=True)
    return player/stock.name

def fixture(pack,repo,folder,cast):
    with ZipFile(pack) as zipped:zipped.extractall(folder)
    media=repo/"Assets/StreamingAssets/Examples/Motions"
    catalog=json.loads((media/"combat.json").read_text("utf8"))["moves"]
    reaction=next(m["motion"] for m in catalog if m["role"]=="blockHit")
    bvh=reaction["asset"][4:]+".bvh"
    shutil.copyfile(media/bvh,folder/"Motions"/bvh)
    document=json.loads((folder/"project.director").read_text("utf-8-sig"))
    if cast=="Sintel":
        a,b=document["actors"]
        for key in ("asset","name"):a[key],b[key]=b[key],a[key]
    document["importedMotions"].append(reaction)
    output=folder/"排练.director"
    output.write_text(json.dumps(document,ensure_ascii=False,indent=2),"utf8")
    return output

if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("task",choices=["study","masks","film"])
    parser.add_argument("--repo",type=Path,default=HERE.parents[2])
    parser.add_argument("--unity",type=Path,default=Path("D:/ProgramFiles/Unity6.2/Editor/Data"))
    parser.add_argument("--out",type=Path,required=True)
    parser.add_argument("--player",type=Path,help="已完整解压的发行 Windows 客户端")
    parser.add_argument("--pack",type=Path)
    parser.add_argument("--revision",default="HEAD")
    parser.add_argument("--overlay",type=Path,help="开发中可替换的四个源码文件所在的仓库副本")
    parser.add_argument("--actor",choices=["Einar","Sintel"],default="Einar")
    parser.add_argument("--variant",choices=["before","after"],default="after")
    parser.add_argument("--record",action="store_true")
    args=parser.parse_args();repo=args.repo.resolve();base=args.out.resolve()
    inputs=base/"分层对照";extra={}
    if args.task=="study":
        if not args.pack:parser.error("study 需要已发行的前伸左臂接触作品包 --pack")
        output=inputs/(args.variant+"-"+args.actor);output.mkdir(parents=True,exist_ok=True)
        project=fixture(args.pack,repo,output,args.actor)
        probe="ResponseStudyProbe";extra.update(RESPONSE_PROJECT=str(project),RESPONSE_SETUP="1",RESPONSE_FILM="1" if args.record else "0")
    elif args.task=="masks":
        output=inputs/"after-Einar";probe="ResponseMaskProbe"
        doc=json.loads((output/"接触后受力.director").read_text("utf-8-sig"))
        (output/"cue.json").write_text(json.dumps(doc["combatCues"][0],ensure_ascii=False),"utf8")
        doc["combatCues"]=[]
        (output/"无事件.director").write_text(json.dumps(doc,ensure_ascii=False),"utf8")
        extra["RESPONSE_MASK"]=str(output)
    else:
        output=base/"宽机位";output.mkdir(parents=True,exist_ok=True);probe="ResponseFilmProbe"
        extra["RESPONSE_INPUTS"]=str(inputs)
        (output/"片场.tsv").write_text("","utf8")
    with tempfile.TemporaryDirectory(prefix="DirectorContactResponse-") as directory:
        stock=(args.player or repo/"Build/Windows/DirectorStudio.exe").resolve()
        player=build(repo,stock,args.revision,args.overlay,args.unity,Path(directory),HERE/(probe+".cs"))
        subprocess.run([player,"-batchmode","-force-d3d11","-screen-width","640","-screen-height","360","-logFile",output/(args.task+".log")],
                       cwd=player.parent,env=dict(os.environ,RESPONSE_OUTPUT=str(output),**extra),timeout=1200,check=True)
