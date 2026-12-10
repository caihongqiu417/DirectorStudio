"""Build an isolated Unity rehearsal, replay two skills and reopen in a separate Player."""
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import uuid
from PIL import Image, ImageChops, ImageStat

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--editor", type=Path, required=True)
    parser.add_argument("--out", type=Path)
    options = parser.parse_args()
    host = options.out.resolve() if options.out else Path(tempfile.mkdtemp(prefix="director-skill-"))
    evidence = host / "Out/skill-evidence"
    built = host / "Out/Ability/Ability.exe"
    for folder in (host/"Assets/Editor", host/"Packages", host/"ProjectSettings", host/"BuildInput", evidence, built.parent):
        folder.mkdir(parents=True, exist_ok=True)
    snapshot = host/"BuildInput"/("ability-"+uuid.uuid4().hex[:8])
    shutil.copytree(ROOT/"Packages/com.cinematic.director", snapshot)
    (host/"Packages/manifest.json").write_text(json.dumps({"dependencies":{"com.cinematic.director":"file:"+snapshot.as_posix()}}))
    (host/"ProjectSettings/ProjectVersion.txt").write_text("m_EditorVersion: 6000.2.6f2\n")
    build = (ROOT/"Tools/VerifyFocal/BuildFocal.cs.txt").read_text(encoding="utf8")
    build = build.replace("BuildFocal", "BuildAbility").replace("FocalProbe", "SkillProbe").replace("Focal", "Ability")
    (host/"Assets/Editor/BuildAbility.cs").write_text(build, encoding="utf8")
    shutil.copy2(HERE/"SkillProbe.cs.txt", host/"Assets/SkillProbe.cs")
    env = os.environ.copy()
    env.setdefault("ALLUSERSPROFILE",env["PROGRAMDATA"])
    subprocess.run([options.editor,"-batchmode","-nographics","-quit","-buildTarget","Win64","-projectPath",host,
                    "-executeMethod","BuildAbility.Build","-logFile",host/"Out/ability-build.log"],
                   cwd=host, env=env, check=True, timeout=1000)
    for phase in ("author","reopen"):
        subprocess.run([built,"-batchmode","-force-d3d11","-trial-pass",phase,"-evidence",evidence,
                        "-director-workspace",evidence/"workspace","-logFile",host/("Out/ability-"+phase+".log")],
                       cwd=host, env=env, check=True, timeout=180)
    author,reopen=(json.loads((evidence/(s+".json")).read_text(encoding="utf8")) for s in ("author","reopen"))
    for k in ("casterId","guardId","openId","crateId","samples"):
        assert author[k]==reopen[k], k
    frames=evidence/"frames"
    assert len(list(frames.glob("*.jpg")))==author["frames"]==84
    original=Image.open(frames/"0015.jpg").convert("RGB")
    replay=Image.open(evidence/"reopen-f15.jpg").convert("RGB")
    diff=ImageChops.difference(original,replay)
    mae=ImageStat.Stat(diff).mean
    assert max(mae)<.5,mae
    subprocess.run(["ffmpeg","-y","-v","error","-framerate","24","-i",str(frames/"%04d.jpg"),
                    "-frames:v","84","-c:v","libx264","-pix_fmt","yuv420p","-crf","18","-movflags","+faststart",
                    str(evidence/"技能遮挡-原速.mp4")],check=True)
    result={"matched":len(author["samples"]),"engine":author["engine"],"gpu":author["gpu"],
            "size":original.size,"fps":24,"frames":84,"reopen_frame15_mean_rgb8_abs_error":mae}
    (evidence/"comparison.json").write_text(json.dumps(result,indent=2))
    print(evidence,flush=True)


if __name__ == "__main__":
    main()
