"""Run from the project root: python Tools/Verification/WorkPackage/package_case.py prepare|checks CASE_DIR."""
import hashlib
import json
import shutil
import sys
import zipfile
from pathlib import Path

examples = Path("Assets/StreamingAssets/Examples")
case = Path(sys.argv[2]).resolve()


def project(name):
    return json.loads((examples / (name + ".director")).read_text("utf-8-sig"))


def prepare():
    dest = case / "sender"
    dest.mkdir(parents=True, exist_ok=False)
    film = project("ElliePerformance")
    film["title"] = "Ellie 的回信"
    film["dialogue"] = project("MandarinLipStudy")["dialogue"]
    for cue in film["dialogue"]:
        cue["actor"] = "ellie"
    board = project("BoardStudy")["boards"][0]
    board["feet"] = board["feet"][:1]
    board["feet"][0]["actor"] = "ellie"
    board["shot"] = film["shots"][0]["id"]
    film["boards"] = [board]
    film["look"] = project("MandarinLipStudy")["look"]
    reference = next((examples / "LookMedia").glob("eeb*.img"))
    film["look"]["reference"] = reference.relative_to(examples).as_posix()
    lut = b"LUT_3D_SIZE 2\n0 0 0\n1 0 0\n0 1 0\n1 1 0\n0 0 1\n1 0 1\n0 1 1\n1 1 1\n"
    lut_ref = "LookMedia/" + hashlib.sha256(lut).hexdigest() + ".cube"
    film["look"]["nodes"].append(dict(kind="Cube", cube=lut_ref, amount=1, enabled=True))
    hdr = next((examples / "Environments").glob("*.hdr"))
    film["stage"]["environment"] = hdr.relative_to(examples).as_posix()
    film["stage"]["environmentName"] = "示例摄影棚全景"
    film["publication"] = dict(author="导演片场 · 作品包联调", description="开放电影演员 Ellie 的一封回信。打开后可调整表情、对白、分镜和摄影。", credits="演员和录音的作者及许可见附件。", notes=[dict(name="接收者改编说明.txt", text="可在同版本客户端重新编辑。模型与录音的授权各见其来源文件。")])
    model = film["actors"][0]["asset"].split(":")[1] + ".glb"
    keys = ["Models/" + model, board["image"], film["look"]["reference"], film["stage"]["environment"]]
    keys += [c["audio"] for c in film["dialogue"]]
    for key in keys:
        (dest / key).parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(examples / key, dest / key)
    (dest / lut_ref).write_bytes(lut)
    (dest / "Media" / "unused.wav").write_bytes(b"unused sibling")
    (dest / "unrelated.txt").write_text("unrelated", "utf-8")
    (dest / "source.director").write_text(json.dumps(film, ensure_ascii=False, indent=2), "utf-8")


def checks():
    with zipfile.ZipFile(case / "Complete.directorpack") as src:
        assert src.testzip() is None
        names = src.namelist()
        assert not any("unused" in n or "unrelated" in n for n in names)
        assert all(not n.startswith(("/", "\\")) and ".." not in n.split("/") for n in names)
        assert {"Credits/ElliePerformance.txt", "Credits/MandarinLipStudy.txt", "Credits/作者附录-001.txt", "作品说明.txt"} <= set(names)
        for n in names:
            if n.startswith(("Models/", "LookMedia/", "Media/", "Environments/")):
                assert (case / "sender" / n).read_bytes() == src.read(n)
        with zipfile.ZipFile(case / "Missing.directorpack", "w", compression=zipfile.ZIP_DEFLATED) as missing:
            for n in names:
                if not n.startswith("Environments/") and n != "package.sha256":
                    missing.writestr(n, src.read(n))
        with zipfile.ZipFile(case / "Checksum.directorpack", "w", compression=zipfile.ZIP_DEFLATED) as changed:
            for n in names:
                changed.writestr(n, b"changed readme" if n == "作品说明.txt" else src.read(n))
        members = [{"name": i.filename, "bytes": i.file_size, "sha256": hashlib.sha256(src.read(i)).hexdigest()} for i in src.infolist()]
        (case / "archive.json").write_text(json.dumps(members, ensure_ascii=False, indent=2), "utf-8")


{"prepare": prepare, "checks": checks}[sys.argv[1]]()
