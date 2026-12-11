"""Build a separate Windows Player to check GUI-authored skill variants and replay them backwards."""
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]


def check_takes(inputs, result):
    def project(name):
        return json.loads((inputs / name).read_text(encoding="utf-8-sig"))

    before = project("Shared.director.json")
    after = project("SingleUse.director.json")
    assert {k: v for k, v in before.items() if k not in ("skills", "title")} == {
        k: v for k, v in after.items() if k not in ("skills", "title")}
    before_uses = before["skills"]["uses"]
    after_uses = after["skills"]["uses"]
    assert before_uses[0] == after_uses[0]
    assert before_uses[0]["skillId"] == before_uses[1]["skillId"]
    assert {k: v for k, v in before_uses[1].items() if k != "skillId"} == {
        k: v for k, v in after_uses[1].items() if k != "skillId"}
    assert after_uses[1]["skillId"] != before_uses[1]["skillId"]

    original = {s["id"]: s for s in before["skills"]["skills"]}
    revised = {s["id"]: s for s in after["skills"]["skills"]}
    variant = revised.pop(after_uses[1]["skillId"])
    assert original == revised
    base = original[before_uses[1]["skillId"]]
    assert variant["range"] < base["range"] and variant["reaction"]["duration"] != base["reaction"]["duration"]

    control, changed = result["takes"]
    assert result["apiIsolation"]
    assert all(t["verifiedReverseFrames"] == t["frames"] for t in result["takes"])
    first, second = (use["id"] for use in before_uses)
    hits = lambda take, use: [h for h in take["hits"] if h["use"] == use]
    assert len(hits(control, first)) > 0 and hits(control, first) == hits(changed, first)
    assert 0 < len(hits(changed, second)) < len(hits(control, second))
    assert all(abs(h["duration"] - variant["reaction"]["duration"]) < .0001 for h in hits(changed, second))


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--unity", type=Path, required=True)
    p.add_argument("--host", type=Path)
    p.add_argument("--inputs", type=Path, default=ROOT / "Examples/Verification/SkillVariants")
    p.add_argument("--build-only", action="store_true")
    p.add_argument("--reuse-player", action="store_true")
    args = p.parse_args()
    host = args.host.resolve() if args.host else Path(tempfile.mkdtemp(prefix="director-skill-variants-"))
    player = host / "Out/Variants/Variants.exe"
    env = os.environ.copy()
    env.setdefault("ALLUSERSPROFILE", env["PROGRAMDATA"])
    if not args.reuse_player:
        for folder in ("Assets/Editor", "Packages", "ProjectSettings"):
            (host / folder).mkdir(parents=True, exist_ok=True)
        package = ROOT / "Packages/com.cinematic.director"
        (host / "Packages/manifest.json").write_text(json.dumps({"dependencies": {
            "com.cinematic.director": "file:" + package.as_posix()}}), encoding="utf8")
        (host / "ProjectSettings/ProjectVersion.txt").write_text("m_EditorVersion: 6000.2.6f2\n", encoding="utf8")
        shutil.copyfile(HERE / "SkillVariantProbe.cs.txt", host / "Assets/SkillVariantProbe.cs")
        build = (ROOT / "Tools/VerifyFocal/BuildFocal.cs.txt").read_text(encoding="utf8")
        build = build.replace("FocalProbe", "SkillVariantProbe").replace("Focal", "Variants")
        (host / "Assets/Editor/BuildVariants.cs").write_text(build, encoding="utf8")
        subprocess.run([args.unity, "-batchmode", "-nographics", "-quit", "-buildTarget", "Win64",
                        "-projectPath", host, "-executeMethod", "BuildVariants.Build", "-logFile", host / "build.log"],
                       env=env, timeout=1100, check=True)
    if args.build_only:
        return
    receipt = host / "contacts.json"
    subprocess.run([player, "-batchmode", "-force-d3d11", "-inputs", args.inputs.resolve(), "-receipt", receipt,
                    "-director-workspace", host / "scratch-work", "-logFile", host / "player.log"],
                   env=env, timeout=300, check=True)
    result = json.loads(receipt.read_text(encoding="utf8"))
    check_takes(args.inputs, result)
    print(receipt)

if __name__ == "__main__":
    main()
