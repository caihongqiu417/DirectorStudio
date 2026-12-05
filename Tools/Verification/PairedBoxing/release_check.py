"""正式客户端在只放作品包的目录打开作品，再从它解开的独立目录渲染全段。"""
import argparse
import ctypes
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import time
import zipfile

from verify import ROOT, TOOL, CITATION, write


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def frame_hashes(movie):
    raw=subprocess.check_output(["ffmpeg","-v","error","-i",movie,"-map","0:v:0","-f","framemd5","-"],text=True)
    return [line.rsplit(",",1)[1].strip() for line in raw.splitlines() if line and not line.startswith("#")]


def verify_open(exe,packed,out):
    documents=ctypes.create_unicode_buffer(1024)
    if ctypes.windll.shell32.SHGetFolderPathW(0,5,0,0,documents): raise OSError("无法读取 Windows 文档目录")
    opened=Path(documents.value)/"导演片场"/"打开的作品"
    name=packed.stem+"-正式复查"
    prior=set(opened.glob(name+"-*"))
    log=out/"正式打开作品包.log"
    with tempfile.TemporaryDirectory(prefix="DirectorBoxingPackage-") as temp:
        isolated=Path(temp)/(name+packed.suffix);shutil.copy2(packed,isolated)
        with zipfile.ZipFile(isolated) as z:
            files={v.filename:hashlib.sha256(z.read(v.filename)).hexdigest() for v in z.infolist()}
        app=subprocess.Popen([exe,"-batchmode","-force-d3d11","-logFile",log,isolated],cwd=exe.parent)
        try:
            deadline=time.monotonic()+240
            while time.monotonic()<deadline:
                if app.poll() is not None: raise RuntimeError(log.read_text("utf-8-sig",errors="replace")[-1000:])
                for folder in set(opened.glob(name+"-*"))-prior:
                    if (folder/"package.sha256").exists() and all((folder/f).is_file() for f in files):
                        if all(sha(folder/f)==value for f,value in files.items()):
                            # 解包线程先完成校验，主线程随后建立演员并求第一帧。若建立失败，客户端会删除这次新建的目录。
                            time.sleep(25)
                            if app.poll() is not None or not folder.is_dir():
                                raise RuntimeError(log.read_text("utf-8-sig",errors="replace")[-1000:])
                            return folder,files
                time.sleep(.5)
            raise TimeoutError("正式 Player 未解出完整作品包")
        finally:
            # 只结束本次由验证脚本启动的批处理进程，随后用独立的正式进程载入刚解出的作品。
            if app.poll() is None: app.terminate()
            app.wait(timeout=20)


def check(args):
    out=args.out.resolve();exe=args.player.resolve();packed=out/"同期拳击·进退对练.directorpack"
    folder,files=verify_open(exe,packed,out)
    credit={name:value for name,value in files.items() if name.startswith("Credits/")}
    raw_files=[f for f in (TOOL/"Upstream").glob("*.bvh")]
    doc=json.loads((folder/"project.director").read_text("utf-8-sig"))
    motions={v["asset"]:v["name"] for v in doc["importedMotions"]}
    for f in raw_files:
        h=sha(f)
        assert motions["bvh:"+h].endswith("原件") and files["Motions/"+h+".bvh"]==h
    assert len(credit)==6 and len([f for f in files if f.startswith("Models/")])==2
    assert any((folder/f).read_text("utf-8-sig")== (TOOL/"Upstream"/"COPYING").read_text("utf-8") for f in credit)
    assert any("10.1109/TVCG.2019.2893247" in (folder/f).read_text("utf-8-sig") for f in credit)
    assert any("ROOT OFFSET" in (folder/f).read_text("utf-8-sig") for f in credit)
    official=out/"正式客户端-进退对练-24fps.mp4"
    subprocess.run([exe,"-batchmode","-force-d3d11","-logFile",out/"正式独立复开渲染.log","--render",
                    folder/"project.director",official,"--width","960","--height","540"],cwd=exe.parent,check=True,timeout=600)
    video=json.loads(subprocess.check_output(["ffprobe","-v","error","-select_streams","v:0","-show_entries",
        "stream=r_frame_rate,nb_frames,width,height","-of","json",official]))["streams"][0]
    assert (video["r_frame_rate"],int(video["nb_frames"]),video["width"],video["height"])==("24/1",41,960,540)
    report=dict(packageSHA=sha(packed),assemblySHA=sha(exe.parent/"DirectorStudio_Data/Managed/Assembly-CSharp.dll"),
                independentOpen=str(folder),packageContents=files,video=video,filmSHA=sha(official))
    first=out/"进退对练-原速全身.mp4"
    if first.exists():
        frames=frame_hashes(official)
        assert frames==frame_hashes(first) and len(set(frames))==41
        report["matchingDecodedFrames"]=len(frames)
    write(out/"正式独立复开.json",report)
    notices=[CITATION,"",f"作品包 SHA-256  {report['packageSHA']}","",
             "两份原始 BVH（可在作品的动作库找到，原采样60Hz，99帧）"]
    notices.extend(f.name+"  Motions/"+sha(f)+".bvh" for f in raw_files)
    notices.extend(["","工作版本只将 BVH 根骨静态偏移 ROOT OFFSET 清零，保留全部根平移、骨骼转角和采样。",
                    "两名演员 Einar 和 Sintel 的授权与署名分别在 Credits/Einar.txt 和 Credits/Sintel.txt。",
                    "InHAC 原作者说明在 Credits/作者附录-002.txt，完整 GNU GPL v3 在 Credits/作者附录-003.txt。",
                    "修改说明在 Credits/作者附录-004.txt。两份动作原件与两份工作版本均随作品包分发。"])
    (out/"同期拳击-来源与许可.txt").write_text("\n".join(notices)+"\n","utf-8-sig")
    print(json.dumps({k:v for k,v in report.items() if k!="packageContents"},ensure_ascii=False))


if __name__=="__main__":
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--out",type=Path,default=ROOT/"Evidence/PairedBoxing")
    cli.add_argument("--player",type=Path,default=ROOT/"Build/Windows/DirectorStudio.exe")
    check(cli.parse_args())
