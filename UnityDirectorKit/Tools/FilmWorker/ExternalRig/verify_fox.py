"""Rebuild the external Fox catalog and record vertex deformation in three independent Win64 film jobs."""
import argparse
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys
import numpy as np
from PIL import Image

here = Path(__file__).resolve().parent
sys.path.insert(0, str(here.parent))
from verify import root, run, save

SOURCE_SHA = "d97044e701822bac5a62696459b27d7b375aada5de8574ed4362edbba94771f7"

def make_catalog(args, out):
    art = out / "AssetInput/Fox"
    art.mkdir(parents=True, exist_ok=True)
    subprocess.run([str(args.blender), "-b", "--python-exit-code", "1", "-P", str(here/"convert_fox.py"),
                    "--", str(args.glb.resolve()), str(art/"Fox.fbx")], check=True)
    content = art.parent
    (content/"Editor").mkdir(exist_ok=True)
    shutil.copyfile(here/"FoxFilmAssets.cs", content/"Editor/FoxFilmAssets.cs")
    shutil.copyfile(here/"FoxFilmSkinProbe.cs", content/"FoxFilmSkinProbe.cs")

    work = args.work.resolve()
    subprocess.run([sys.executable, str(here.parent/"build.py"), "--unity", str(args.unity),
                    "--work", str(work), "--content", str(content), "--player-dir", str(out/"Film")], check=True)
    # The editor preprocess callback creates three assets in the copied content folder.
    # The next ordinary build can remove them using the same private file inventory.
    imported = work/"Host/Assets/FilmContent"
    inventory = work/"Host/ProjectSettings/FilmContent.json"
    entries = set(json.loads(inventory.read_text("utf-8")))
    for created in ["Fox/KhronosFox.prefab", "Fox/FoxPalette.mat", "Resources/DirectorCastProfiles/KhronosFox.asset"]:
        assert (imported/created).is_file()
        entries.update([created, created + ".meta"])
    save(inventory, sorted(entries))


def take_samples(args, out):
    project = json.loads(next((root/"Examples/Verification/Footing").glob("*.director.json")).read_text("utf-8-sig"))
    project["title"] = "Fox gait"
    actor = project["cast"]["actors"][0]
    actor.update(appearance="khronos-fox-v1", adaptFeetToGround=False, useTerrainGaits=False)
    source = out/"fox.director.json"
    save(source, project)
    times = (4, 11, 23)
    results = []
    positions = []
    for frame in times:
        job = out/f"take-{frame}"
        receipt = run(out/"Film/DirectorFilm.exe", job, source, first=frame, samples=8)
        assert receipt["skinnedParts"] == 1 and receipt["cast"] == 1
        probe = json.loads((job/"frames/skin.json").read_text("utf-8-sig"))
        pos = np.array([[v[k] for k in "xyz"] for v in probe["verticesMeters"]])
        assert np.all(np.isfinite(pos)) and len(probe["bones"]) >= 20
        result = json.loads((job/"frames/report.json").read_text("utf-8-sig"))["frames"][0]
        results.append(dict(frame=frame, pathSamples=[result["firstIteration"],result["lastIteration"]],
                            root=result["actorRoots"][0], vertexCount=len(pos), sizeMeters=np.ptp(pos,axis=0).tolist()))
        positions.append(pos)
    # Inter-vertex distances are invariant to translation and rotation of the complete model.
    # Every hundredth vertex is an anchor; compare its distance to every vertex.
    spans = [np.linalg.norm(p[::100,None]-p[None,:],axis=2) for p in positions]
    deltas = []
    for i in range(1,len(spans)):
        d = np.abs(spans[i] - spans[i-1]); rms = float(np.sqrt(np.mean(d*d)))
        assert rms > .002 and d.max() > .02, (rms,d.max())
        deltas.append(dict(frames=[times[i-1], times[i]], pairs=int(d.size), rmsMeters=rms,
                           maxMeters=float(d.max()), fractionAbove1cm=float((d>.01).mean())))
    summary = dict(sourceSHA256=SOURCE_SHA, appearance=actor["appearance"], unity="6000.2.6f2",
                   device=receipt["device"], bones=probe["bones"], frames=results, nonRigidDistances=deltas)
    if args.stock:
        check = run(args.stock, out/"stock", source, fail=True)
        reason = json.loads((out/"stock/frames/report.json").read_text("utf-8-sig"))["message"]
        assert "khronos-fox-v1" in reason
        summary["stockCatalog"] = dict(code=check["code"], png=check["frames"], reason=reason)
    strip = Image.new("RGB", (len(times) * 384, 216))
    for i, frame in enumerate(times):
        with Image.open(out/f"take-{frame}/frames/000000.png") as still:
            strip.paste(still, (i*384, 0))
    strip.save(out/"three-poses.png")
    save(out/"verification.json", summary)
    print(json.dumps(summary,ensure_ascii=True))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("unity", "blender", "glb", "work", "out"):
        parser.add_argument("--"+key,required=True,type=Path)
    parser.add_argument("--stock",type=Path)
    args = parser.parse_args()
    assert hashlib.sha256(args.glb.read_bytes()).hexdigest() == SOURCE_SHA
    output = args.out.resolve()
    make_catalog(args, output)
    take_samples(args, output)
