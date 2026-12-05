"""将冻结的双人复拍工程、两个演员、配对动捕和原始署名打成可继续编辑的 .directorpack。"""

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import struct
import subprocess
import tempfile
from zipfile import ZipFile

TOOL = Path(__file__).resolve().parent
ROOT = TOOL.parents[2]
STREAMING = ROOT / "Assets/StreamingAssets"
ASSEMBLY = ROOT / "Build/Windows/DirectorStudio_Data/Managed/Assembly-CSharp.dll"
SOURCE = ROOT / "Evidence/PartnerGripRetake/牵引与抵住-手部复拍.director"
CAST = {
    "570f130dbb5a19f0ba69c5953b9dbf3ddcb79890d06e9851bd11333c5d644239": "Einar",
    "87b119831269f3e841832ae37358843955160050810b9070b71aa0ab429a33ea": "Sintel",
}
MOTIONS = {
    "cd677a3640061bb0c7d921d4ff0a1a6dad3dc4932ca9cfb09f7a461d72810d9d": "18_04",
    "f9265ea493c0b4dbe9ccee098a8ee636f32a49d37f6377eaba2cd04c399d6f94": "19_04",
}
PAIR = {"Einar": "18_04", "Sintel": "19_04"}
LICENSES = ("Einar.txt", "Sintel.txt", "CMUStagePerformance.txt")


def sha256(path):
    with path.open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest()


def official(action, assembly, source, dest=None):
    command = [
        "pwsh",
        "-NoProfile",
        "-NonInteractive",
        "-File",
        str(TOOL / "project_package.ps1"),
        action,
        str(assembly),
        str(source),
    ]
    if dest is not None:
        command.append(str(dest))
    return subprocess.check_output(command, encoding="utf-8-sig").strip()


def local_asset(rel, roots):
    for root in roots:
        candidate = root / rel
        if candidate.is_file():
            return candidate
    stem = Path(rel).stem
    if rel.startswith("Models/") and stem in CAST:
        name = CAST[stem]
        return STREAMING / "Casting" / name / (name + ".glb")
    raise FileNotFoundError("工程引用的素材不存在：" + rel)


def check_embedded_glb(path):
    with path.open("rb") as file:
        magic, version, total, chunk, kind = struct.unpack("<4sIII4s", file.read(20))
        if (magic, version, total, kind) != (b"glTF", 2, path.stat().st_size, b"JSON"):
            raise ValueError("GLB 文件头无法识别：" + path.name)
        gltf = json.loads(file.read(chunk))
    for item in gltf.get("buffers", []) + gltf.get("images", []):
        if item.get("uri") and not item["uri"].startswith("data:"):
            raise ValueError("模型仍依赖外部贴图或缓冲区：" + item["uri"])


def check_scene(doc, require_contact):
    actors = doc["actors"]
    if {a["asset"] for a in actors} != {"castglb:" + h for h in CAST} or len(actors) != 2:
        raise ValueError("复拍工程应使用 Einar、旅行装 Sintel 两个独立演员。")
    ids = {a["id"] for a in actors}
    if len(ids) != 2 or "" in ids:
        raise ValueError("演员实例编号缺失或重复。")
    clips = {m["asset"]: m for m in doc["importedMotions"]}
    for model_hash, name in CAST.items():
        motion_hash = next(h for h, take in MOTIONS.items() if take == PAIR[name])
        actor = next(a for a in actors if a["asset"] == "castglb:" + model_hash)
        key = "bvh:" + motion_hash
        if key not in clips or MOTIONS[motion_hash] not in clips[key].get("credit", ""):
            raise ValueError("缺少配对动捕或其出处：" + MOTIONS[motion_hash])
        if not any(a.get("clip") == key for a in actor.get("actions", [])):
            raise ValueError(actor["name"] + " 的动作轨没有排入 " + MOTIONS[motion_hash])

    contacts = []
    for c in doc.get("contacts", []):
        if not c.get("actorTarget"):
            continue
        if c["actor"] not in ids or c["target"] not in ids or c["actor"] == c["target"]:
            raise ValueError("双人接触引用了错误的演员实例。")
        start = c["start"]
        end = start + c.get("fadeIn", 5) + max(1, c.get("hold", 18)) + c.get("fadeOut", 5)
        if not 0 <= start < end <= doc["duration"]:
            raise ValueError("接触区间超过作品范围：" + c["id"])
        contacts.append((start, end - 1))
    if require_contact and not contacts:
        raise ValueError("没有找到复拍工程的演员间接触区间。")
    return contacts


def verify_package(archive, assembly, require_contact, source=None):
    with tempfile.TemporaryDirectory(prefix="PartnerGripReceiver-") as work:
        received = Path(official("unpack", assembly, archive, Path(work)))
        if source and source.read_bytes() != received.read_bytes():
            raise ValueError("接收方工程与冻结原件不一致。")
        project_sha256 = sha256(received)
        doc = json.loads(received.read_text("utf-8-sig"))
        contacts = check_scene(doc, require_contact)
        references = set(official("references", assembly, received).splitlines())
        with ZipFile(archive) as z:
            files = set(z.namelist())
        assets = {name for name in files if "/" in name and not name.startswith("Credits/")}
        if "package.sha256" not in files or assets != references:
            raise ValueError("清单或实际依赖与已接收的工程不一致。")
        for name in references:
            file = received.parent / name
            if re.fullmatch(r"[0-9a-f]{64}", file.stem) and sha256(file) != file.stem:
                raise ValueError("接收方素材与工程资源编号不符：" + name)
            if file.suffix == ".glb":
                check_embedded_glb(file)
        for name in LICENSES:
            if (received.parent / "Credits" / name).read_bytes() != (
                STREAMING / "Licenses" / name
            ).read_bytes():
                raise ValueError("接收方缺少原始许可：" + name)
    return {
        "package": str(archive),
        "sha256": sha256(archive),
        "projectSha256": project_sha256,
        "bytes": archive.stat().st_size,
        "fps": doc["fps"],
        "frames": doc["duration"],
        "contactsInclusive": contacts,
        "references": sorted(references),
        "credits": list(LICENSES),
    }


def make_package(source, output, assembly, asset_roots, require_contact):
    if output.suffix.lower() != ".directorpack":
        raise ValueError("输出扩展名应为 .directorpack。")
    doc = json.loads(source.read_text("utf-8-sig"))
    check_scene(doc, require_contact)
    references = set(official("references", assembly, source).splitlines())
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="PartnerGripPackage-", dir=output.parent) as work:
        temp = Path(work)
        stage = temp / "assets"
        stage.mkdir()
        shutil.copyfile(source, stage / "project.director")
        for rel in sorted(references):
            origin = local_asset(rel, [source.parent, *asset_roots, STREAMING / "Examples"])
            dest = stage / rel
            dest.parent.mkdir(exist_ok=True, parents=True)
            shutil.copyfile(origin, dest)
        credits = stage / "Credits"
        credits.mkdir()
        for name in LICENSES:
            shutil.copyfile(STREAMING / "Licenses" / name, credits / name)
        publication = doc.get("publication") or {}
        notes = []
        for i, note in enumerate(publication.get("notes") or [], 1):
            leaf = f"作者附录-{i:03}.txt"
            (credits / leaf).write_text(note.get("text", ""), "utf8")
            notes.append(f"{note.get('name', '')}　Credits/{leaf}")
        readme = [
            doc["title"],
            "",
            f"{doc['fps']} fps，{doc['duration']} 帧。",
            "在导演片场中打开本包，可继续编辑演员、动作、走位、接触和机位。",
            "两位演员和两份动捕均随包收集。同版本 Windows 客户端提供内置片场资源。",
            publication.get("author", ""),
            publication.get("description", ""),
            publication.get("credits", ""),
            *("Credits/" + n for n in LICENSES),
            *notes,
        ]
        (stage / "作品说明.txt").write_text("\n".join(s for s in readme if s) + "\n", "utf8")

        archive = temp / output.name
        official("pack", assembly, stage, archive)
        receipt = verify_package(archive, assembly, require_contact, source)
        os.replace(archive, output)
    receipt["package"] = str(output)
    return receipt


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, nargs="?", default=SOURCE)
    parser.add_argument(
        "--output", type=Path, help="默认写入 Evidence/PartnerGripRetake 下同名作品包"
    )
    parser.add_argument("--verify-only", type=Path, help="复验收到的作品包，无需工程原件")
    parser.add_argument("--assembly", type=Path, default=ASSEMBLY)
    parser.add_argument("--asset-root", type=Path, action="append", default=[])
    parser.add_argument(
        "--require-contact", action="store_true", help="交付手部复拍版时须有有效的双人接触轨"
    )
    args = parser.parse_args()
    if args.verify_only:
        result = verify_package(
            args.verify_only.resolve(), args.assembly.resolve(), args.require_contact
        )
    else:
        src = args.source.resolve()
        dest = (args.output or SOURCE.parent / (src.stem + ".directorpack")).resolve()
        result = make_package(
            src,
            dest,
            args.assembly.resolve(),
            [p.resolve() for p in args.asset_root],
            args.require_contact or src == SOURCE.resolve(),
        )
    print(json.dumps(result, ensure_ascii=False, indent=2))
