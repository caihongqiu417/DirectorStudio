"""Build an independent Windows Player from a supplied .tgz, then measure native walk cycles and two source recordings."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys

from analyze import main as analyze


HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "VerifyUPM"))
from verify import private_player


def git_input(repo, name, target):
    """Sparse DirectorStudio checkouts may contain the original asset only in the Git object database."""
    path = repo / name
    if path.is_file():
        shutil.copyfile(path, target)
    else:
        with target.open("wb") as output:
            subprocess.run(["git", "-C", str(repo), "show", "HEAD:" + name], stdout=output, check=True)


def sha256(path):
    with path.open("rb") as source:
        return hashlib.file_digest(source, "sha256").hexdigest()


def run(editor, archive, output, repo):
    environment = os.environ.copy()
    environment.setdefault("ALLUSERSPROFILE", environment.get("PROGRAMDATA", r"C:\ProgramData"))
    environment["GAIT_OUTPUT"] = str(output)
    environment["GAIT_BVH"] = str(output / "motion")
    project = output / "Host"
    for sub in ["Host/Assets/Editor", "Host/Input", "Host/Packages", "Host/ProjectSettings", "motion"]:
        (output / sub).mkdir(parents=True, exist_ok=True)

    # Only materials referenced by the study enter this independent host. The release archive is used as supplied.
    shutil.copyfile(archive, project / "Input" / archive.name)
    shutil.copyfile(HERE / "GaitProbe.cs", project / "Assets/GaitProbe.cs")
    shutil.copyfile(HERE / "GaitBuild.cs", project / "Assets/Editor/GaitBuild.cs")
    git_input(repo, "Assets/Runtime/BvhClip.cs", project / "Assets/BvhClip.cs")
    for name in ["82_08.bvh", "36_28.bvh", "LICENSE.txt", "catalog.json"]:
        git_input(repo, "Assets/StreamingAssets/Locomotion/" + name, output / "motion" / name)

    manifest = {"dependencies": {"com.cinematic.director": "file:../Input/" + archive.name}}
    (project / "Packages/manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
    (project / "ProjectSettings/ProjectVersion.txt").write_text("m_EditorVersion: 6000.2.6f2\n", encoding="utf-8")
    subprocess.run([str(editor), "-batchmode", "-nographics", "-quit", "-buildTarget", "Win64",
                    "-projectPath", str(project), "-executeMethod", "GaitBuild.Run",
                    "-logFile", str(output / "build.log")], env=environment, check=True)
    private_player(output / "Player/Gait.exe", output, environment)
    analyze(output)
    player = json.loads((output / "player.json").read_text("utf-8-sig"))
    metrics = json.loads((output / "gait-review.json").read_text("utf-8"))
    receipt = {
        "unity": player["unity"], "graphics": player["graphics"], "archiveSha256": sha256(archive),
        "parserSha256": sha256(project / "Assets/BvhClip.cs"),
        "sourceHashes": {name: sha256(output / "motion" / name) for name in ["82_08.bvh", "36_28.bvh"]},
        "sources": player["sources"], "rigs": metrics["rigs"], "sourceQueries": metrics["sourceQueries"],
        "groundSelection": "Per-side height percentile on isolated shoe curve, low/backward on fit foot, all low intervals on held-out foot.",
        "clock": "Interpolated at 240 intervals per cycle; both original walk clips have 24fps key sampling.",
        "routeVelocityForComparisonMps": 1.4,
        "sourceQueryScope": "24Hz first-frame search over two test clips, speed/rise term only, no prior frame or route.",
    }
    (output / "results.json").write_text(json.dumps(receipt, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--editor", required=True, type=Path)
    parser.add_argument("--archive", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--source-repo", type=Path, default=HERE.parents[2],
                        help="DirectorStudio repository containing Assets/Runtime/BvhClip.cs")
    args = parser.parse_args()
    run(args.editor.resolve(), args.archive.resolve(), args.output.resolve(), args.source_repo.resolve())
