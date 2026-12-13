"""Compile the archived skin test into a private non-graphics player, one job at a time."""
from pathlib import Path
import os, subprocess, shutil, sys, hashlib, zipfile, json
from setup_skin import ROOT, OUT, SOURCE, RUN, load, REVERSED

REV="915b2e9"
HERE=Path(__file__).resolve().parent
UNITY=Path(os.environ.get("UNITY_EDITOR_DATA","D:/ProgramFiles/Unity6.2/Editor/Data"))
PLAYER=OUT/"player"
PRIVATE=OUT/"archive"
COPIES=OUT/"inputs"
CACHE=OUT/"cache"


def archived(name):
    return subprocess.check_output(["git","show",REV+":"+name],cwd=ROOT).decode("utf-8-sig")


def prepare():
    CACHE.mkdir(exist_ok=True)
    COPIES.mkdir(exist_ok=True)
    for name in ("Models","Motions"):
        if not (COPIES/name).exists():
            shutil.copytree(SOURCE/name,COPIES/name)
    for t in load(RUN/"report.json")["tests"]:
        name=t["source"]["name"]+".director"
        shutil.copyfile(SOURCE/name,COPIES/name)
    if not PLAYER.exists():
        shutil.copytree(ROOT/"Build/Windows",PLAYER)
    z=OUT/"archive.zip"
    if not z.exists():
        paths=subprocess.check_output(["git","ls-tree","-r","--name-only",REV,"Assets/Runtime","Assets/Art"],cwd=ROOT).decode().splitlines()
        subprocess.run(["git","archive","--format=zip","-o",str(z),REV,*[p for p in paths if p.endswith(".cs")]],cwd=ROOT,check=True)
    with zipfile.ZipFile(z) as f:
        f.extractall(PRIVATE)
    hashes=load(SOURCE/"蒙皮源码散列.json")
    checked=set()
    for path in PRIVATE.rglob("*.cs"):
        if path.name in hashes:
            assert hashlib.sha256(path.read_bytes().replace(b"\n",b"\r\n")).hexdigest()==hashes[path.name]
            checked.add(path.name)
        src=path.read_text("utf-8-sig")
        # Route even incidental reads and caches away from the user's working projects.
        src=src.replace("UnityEngine.Application.persistentDataPath","Application.persistentDataPath")
        src=src.replace("Application.persistentDataPath",'@"'+str(CACHE)+'"')
        src=src.replace("Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments)",'@"'+str(CACHE)+'"')
        if path.name=="DirectorApp.cs":
            needle="gameObject.AddComponent<DirectorWorkbench>();"
            assert src.count(needle)==1
            src=src.replace(needle,"gameObject.AddComponent<PartnerHandsProbe>();").replace("gameObject.AddComponent<DirectorDesk>();","")
        path.write_text(src,encoding="utf8")
    assert checked==set(hashes)
    probe=archived("Tools/Verification/PartnerGripRetake/PartnerHandsProbe.cs")
    labels=archived("Tools/Verification/SurfaceGrip/GripProbe.cs")
    body=probe[:probe.index("    IEnumerator Start()")].replace("using System;","using System;\nusing System.Reflection;")
    roles=labels[labels.index("public sealed partial class StagePlayback"):labels.index("// 独立 Player")]
    code="#define QA_RENDER_SKIN_WEIGHTS\n"+body+(HERE/"probe.cs.inc").read_text("utf8")+"\n"+roles
    generated=OUT/"PartnerHandsProbe.cs"
    generated.write_text(code,"utf8")
    managed=PLAYER/"DirectorStudio_Data/Managed"
    rsp=OUT/"build.rsp"
    lines=["-nologo","-noconfig","-nostdlib+","-target:library","-langversion:9","-optimize+","-parallel-",
           "-define:UNITY_STANDALONE_WIN;UNITY_STANDALONE;UNITY_6000_2_OR_NEWER;UNITY_64;ENABLE_LEGACY_INPUT_MANAGER",
           '-out:"'+str(managed/"Assembly-CSharp.dll")+'"']
    lines+=['-r:"'+str(p)+'"' for p in managed.glob("*.dll") if p.name!="Assembly-CSharp.dll"]
    lines+=['"'+str(p)+'"' for p in [generated,*PRIVATE.rglob("*.cs")]]
    rsp.write_text("\n".join(lines),"utf8")
    command=[UNITY/"NetCoreRuntime/dotnet.exe",UNITY/"DotNetSdkRoslyn/csc.dll","@"+str(rsp)]
    with (OUT/"compile.log").open("wb") as out:
        subprocess.run(command,cwd=OUT,stdout=out,stderr=subprocess.STDOUT,check=True)


def run(label):
    folder=OUT/label
    folder.mkdir(exist_ok=True)
    kind="reverse" if label in REVERSED else label
    env=dict(os.environ,SKIN_OUT=str(folder),SKIN_LOCATION=str(COPIES),SKIN_JOB=kind)
    # The executable, all scene files, outputs and logs are private copies.
    command=[PLAYER/"DirectorStudio.exe","-batchmode","-nographics","-disable-gpu-skinning","-noaudio",
             "-job-worker-count","1","-logFile",str(folder/"capture.log")]
    subprocess.run(command,env=env,cwd=PLAYER,check=True,timeout=540,creationflags=subprocess.CREATE_NO_WINDOW)
    log=(folder/"capture.log").read_text("utf8",errors="replace")
    assert "NullGfxDevice" in log
    for case in load(RUN/"report.json")["tests"]:
        assert f"BODY_SAMPLE {case['index']} {case['length']}" in log
    assert (folder/"complete.txt").exists()


if __name__=="__main__":
    for job in sys.argv[1:]:
        if job=="build":
            prepare()
        else:
            if not job.isalnum():
                raise ValueError(job)
            names=[t["source"]["name"] for t in load(RUN/"report.json")["tests"]]
            (COPIES/"names.txt").write_text("\n".join(names),"utf8")
            run(job)
