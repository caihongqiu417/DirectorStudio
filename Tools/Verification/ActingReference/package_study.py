"""用正式 Windows 文件对话框打包点头修订，再以全新的 LocalLow 素材缓存打开并另存。"""
import argparse
import hashlib
import os
from pathlib import Path
import shutil
import sys
import tempfile
import time
import zipfile
import json

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "Mocap"))
from compass_package import compare_fields
from player_import import PlayerWindow, click, close, company, digest, launch, picker, read, wait, write


def new_profile():
    name = "DirActR" + os.urandom(4).hex()
    profile = Path(os.environ["USERPROFILE"])/"AppData/LocalLow"/name
    assert not profile.exists(), profile
    return name, profile


def run(exe, source, output):
    original = read(source)
    resource = "Motions/" + original["importedMotions"][0]["asset"].split(":")[1] + ".bvh"
    bvh = (source.parent/resource).read_bytes()
    source_hash = digest(source)
    work = Path(tempfile.mkdtemp(prefix="DirectorActingReference-"))
    data = work/"Player/DirectorStudio_Data"
    shutil.copytree(exe.parent, data.parent)
    assembly = Path("DirectorStudio_Data/Managed/Assembly-CSharp.dll")
    assert digest(exe) == digest(data.parent/exe.name)
    assert digest(exe.parent/assembly) == digest(data.parent/assembly)
    staged = work/"发送方作品"/source.name
    staged.parent.mkdir()
    shutil.copyfile(source, staged)
    (staged.parent/"Motions").mkdir()
    shutil.copyfile(source.parent/resource, staged.parent/resource)
    output.mkdir(parents=True,exist_ok=True)
    pack = output/"导演修订.directorpack"
    if pack.exists():
        raise FileExistsError("请选择没有同名作品包的输出目录 "+str(output))

    sender,_ = new_profile()
    company(data, "Director Studio", sender)
    state = {"exe":str(data.parent/exe.name), "tmp":str(work)}
    launch(state, staged, "sender")
    try:
        win = PlayerWindow(state["pid"])
        click(win,260,30)
        win.capture(output/"发送端作品面板.png")
        click(win,1120,494)
        picker(state["pid"], pack)
        wait(pack.exists, "发送方未导出作品包",60)
    finally:
        close(state)
    assert source_hash == digest(source) == digest(staged)
    with zipfile.ZipFile(pack) as archive:
        assert archive.testzip() is None
        entries = archive.namelist()
        packed = json.loads(archive.read("project.director"))
        assert archive.read(resource) == bvh
        assert [name for name in entries if name.startswith("Motions/")] == [resource]
        assert not any(name.startswith("Models/") for name in entries)
        for key in original:
            compare_fields(original[key], packed[key], key)
        notes = archive.read("作品说明.txt").decode("utf-8-sig")
        assert packed["importedMotions"][0]["credit"] in notes and "NSF EIA-0196217" in notes
        assert "HarborPilot" in notes
        appendix = archive.read("Credits/作者附录-001.txt").decode("utf-8-sig")
        assert "https://mocap.cs.cmu.edu/search.php?subjectnumber=79" in appendix and "Neck1" in appendix
    receiver,profile = new_profile()
    company(data,sender,receiver)
    launch(state,pack,"receiver")
    try:
        win = PlayerWindow(state["pid"])
        cache = profile/"导演片场/动作缓存"/Path(resource).name
        wait(cache.is_file,"新用户未解出 BVH")
        assert digest(cache) == hashlib.sha256(bvh).hexdigest()
        saved = output/"收件端另存"/source.name
        saved.parent.mkdir(exist_ok=True)
        click(win,1017,29)
        picker(state["pid"],saved)
        wait(saved.exists,"收件方未另存",60)
        assert read(saved) == packed
        assert (saved.parent/resource).read_bytes() == bvh
        f = 37
        click(win,round(292+700*(f+.5)/packed["duration"]),656)
        time.sleep(.6)
        win.capture(output/"收件端点头实拍.png")
    finally:
        close(state)
    motion = packed["importedMotions"][0]
    pose = packed["actors"][0]["poses"][0]
    assert motion["joints"][0]["semantic"] == "Neck" and motion["joints"][0]["source"] == "Neck1"
    assert len(pose["joints"]) == 1 and pose["joints"][0]["joint"] == "Head"
    report = dict(package=str(pack), bytes=pack.stat().st_size, sha256=digest(pack), entries=entries,
          source=str(source), sourceSha256=source_hash, player=str(exe), exeSha256=digest(exe),
          assemblySha256=digest(exe.parent/assembly), isolation="正式 EXE 和程序集一致，只在测试副本改 Unity 公司名生成两个独立缓存。",
          sender=sender, receiver=receiver, receiverRoot=str(profile), receiverHadNoPersistentDataAtStart=True,
          receiverCache=str(cache), receiverSaved=str(saved), savedEqualsPackedDocument=True,
          sourceBVHMatchesArchiveCacheAndResave=True, resource=resource, bvhBytes=len(bvh), bvhSha256=digest(cache),
          fps=packed["fps"], frames=packed["duration"], actor=packed["actors"][0]["asset"],
          clip=packed["actors"][0]["actions"][0], motion=motion, pose=pose, credits=packed["publication"],
          screenshotRequestedFrame=37, logs=str(work))
    write(output/"作品包复开验收.json", report)
    print(json.dumps({k:report[k] for k in ("package","bytes","sha256","frames","savedEqualsPackedDocument")},ensure_ascii=True))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--player",type=Path,required=True)
    parser.add_argument("--project",type=Path,required=True)
    parser.add_argument("--out",type=Path,required=True)
    args=parser.parse_args()
    run(args.player.resolve(),args.project.resolve(),args.out.resolve())
