"""Pack a Unity SDK with npm, install the resulting archive in two independent hosts, then run both Players."""
import argparse
import base64
import concurrent.futures
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import tarfile
import uuid

import pywintypes
import win32con
import win32event
import win32process
import win32service
from PIL import Image, ImageStat


def digest(path):
    with path.open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest()


def save(file, data):
    file.write_text(json.dumps(data, ensure_ascii=False, indent=2)+"\n", encoding="utf-8")


def pack(source, output, archive=None):
    metadata = json.loads((source/"package.json").read_text("utf-8-sig"))
    if archive:
        archive=archive.resolve()
        if archive.parent!=output:raise ValueError("The tarball under verification must be in --output")
    else:
        result = subprocess.run([shutil.which("npm.cmd"), "pack", "--json", "--ignore-scripts", "--pack-destination", str(output)],
                                cwd=source, capture_output=True, text=True, encoding="utf-8", check=True)
        archive = output/json.loads(result.stdout)[0]["filename"]
    inputs = {p.relative_to(source).as_posix(): p for p in source.rglob("*") if p.is_file()}
    contents = set()
    with tarfile.open(archive,"r|gz") as packed:
        for member in packed:
            if not member.isfile():continue
            name=member.name.removeprefix("package/")
            contents.add(name)
            if name not in inputs:raise ValueError(f"Unexpected package file: {name}")
            with packed.extractfile(member) as item:
                if hashlib.file_digest(item, "sha256").hexdigest()!=digest(inputs[name]):
                    raise ValueError(f"Archived content differs from {name}")
        if contents!=inputs.keys():raise ValueError(f"Missing package files: {inputs.keys()-contents}")
    with archive.open("rb") as f:
        integrity=base64.b64encode(hashlib.file_digest(f,"sha512").digest()).decode()
    summary = {"name":metadata["name"],"version":metadata["version"],"filename":archive.name,
               "bytes":archive.stat().st_size,"sha256":digest(archive),"entries":len(inputs),"integrity":"sha512-"+integrity}
    save(output/"archive.json", summary)
    return archive


def private_player(app, path, env):
    desktop_name = "DirectorUPM-"+uuid.uuid4().hex[:12]
    desktop = win32service.CreateDesktop(desktop_name,0,win32con.MAXIMUM_ALLOWED,pywintypes.SECURITY_ATTRIBUTES())
    start = win32process.STARTUPINFO()
    start.lpDesktop = "winsta0\\"+desktop_name
    try:
        argv=[str(app),"-force-d3d11","-screen-fullscreen","0","-screen-width","1000","-screen-height","700",
              "-logFile",str(path/"Player.log"),"-director-workspace",str(path/"works")]
        process,thread,_,_=win32process.CreateProcess(str(app),subprocess.list2cmdline(argv),None,None,
                                                      False,win32con.CREATE_UNICODE_ENVIRONMENT,env,str(app.parent),start)
        thread.Close()
        try:
            if win32event.WaitForSingleObject(process,360000)!=win32event.WAIT_OBJECT_0:
                raise TimeoutError(f"Runtime trial did not complete: {path}")
            code=win32process.GetExitCodeProcess(process)
            if code:raise subprocess.CalledProcessError(code,argv)
        finally:
            process.Close()
    finally:
        desktop.CloseDesktop()


def verify_host(variant, archive, unity, project, resume=False):
    trial = archive.parent/variant
    host = trial/"Project"
    for child in ["Assets/Editor","Packages","ProjectSettings","Input"]:
        (host/child).mkdir(parents=True,exist_ok=True)
    local_archive = host/"Input"/archive.name
    if (host/"Library").exists() and not (resume and local_archive.exists() and digest(local_archive)==digest(archive)):
        raise ValueError(f"Use a fresh host directory without Library: {host}")
    shutil.copyfile(archive,local_archive)
    spec = "file:../Input/"+archive.name
    save(host/"Packages/manifest.json",{"dependencies":{"com.cinematic.director":spec}})
    (host/"ProjectSettings/ProjectVersion.txt").write_text("m_EditorVersion: 6000.2.6f2\n",encoding="utf-8")
    fixture = Path(__file__).resolve().parent
    shutil.copyfile(fixture/"HostBuild.cs",host/"Assets/Editor/HostBuild.cs")
    shutil.copyfile(fixture/"HostProbe.cs",host/"Assets/HostProbe.cs")
    works=trial/"works"
    works.mkdir(exist_ok=True)
    copied=works/project.name
    shutil.copyfile(project,copied)
    env=os.environ.copy()
    env.setdefault("ALLUSERSPROFILE",env.get("PROGRAMDATA",r"C:\ProgramData"))
    env.update(DIRECTOR_UPM_TRIAL=str(trial),DIRECTOR_UPM_HOST=variant,DIRECTOR_UPM_PROJECT=str(copied))
    subprocess.run([str(unity),"-batchmode","-nographics","-quit","-buildTarget","Win64","-projectPath",str(host),
                    "-executeMethod","HostBuild.Run","-logFile",str(trial/"Editor.log")],env=env,check=True,timeout=1800)
    resolved=json.loads((trial/"installation.json").read_text("utf-8-sig"))
    locked=json.loads((host/"Packages/packages-lock.json").read_text("utf-8-sig"))["dependencies"]["com.cinematic.director"]
    if locked["source"]!="local-tarball" or not locked["version"].endswith(".tgz"):
        raise ValueError(locked)
    cache=Path(resolved["resolved"]).resolve()
    if not cache.is_relative_to(host/"Library/PackageCache"):
        raise ValueError(f"Unexpected package resolver cache: {cache}")
    with tarfile.open(archive) as package:
        for member in package:
            if not member.isfile() or not member.name.startswith("package/Runtime/"):continue
            p=cache/member.name.removeprefix("package/")
            with package.extractfile(member) as f:
                if digest(p)!=hashlib.file_digest(f,"sha256").hexdigest():
                    raise ValueError(f"Cache differs from archive: {p}")
    private_player(trial/"Player/Host.exe",trial,env)
    with Image.open(trial/"viewport.png") as view:
        width,height=view.size
        if (width,height)!=(960,540) or max(ImageStat.Stat(view.convert("RGB")).stddev)<15:
            raise ValueError("Director runtime didn't render the test performance")
    summary={"host":variant,"tarballSha256":digest(local_archive),"inputProjectSha256":digest(project),
             "cache":resolved,"lock":locked,"viewportPixels":[width,height],
             "runtime":json.loads((trial/"runtime.json").read_text("utf-8-sig"))}
    save(trial/"proof.json",summary)
    return summary


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    for name in ["source","output","unity","project"]:
        parser.add_argument("--"+name,required=True,type=Path)
    parser.add_argument("--archive",type=Path,help="Verify a pre-packed file without rewriting it")
    parser.add_argument("--resume-fixture",action="store_true",help="Rebuild the same trial host after editing only its test fixture")
    choices=parser.parse_args()
    output=choices.output.resolve()
    output.mkdir(parents=True,exist_ok=True)
    archive=pack(choices.source.resolve(),output,choices.archive)
    with concurrent.futures.ThreadPoolExecutor(2) as pool:
        trials=[pool.submit(verify_host,name,archive,choices.unity.resolve(),choices.project.resolve(),choices.resume_fixture) for name in ["empty","existing"]]
        proof=[job.result() for job in trials]
    save(output/"two-hosts.json",proof)
    print(f"{archive}: {digest(archive)}, passed both clean hosts")
