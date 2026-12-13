"""Run two real .directorpack cases on a private CPU-only copy of the player."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[4]
CORE = Path.home() / "Documents/ZaojingReview/CinePhysics-1213/core"
OUT = CORE / "project/player"
STOCK = ROOT / "Build/Windows"
UNITY = Path(os.environ.get("UNITY_EDITOR_DATA", ""))


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def write(path, data):
    with path.open("x", encoding="utf8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)


def command(args, work, log, timeout=420):
    with log.open("xb") as output:
        result = subprocess.run(args, cwd=work, stdout=output, stderr=subprocess.STDOUT,
                                timeout=timeout, creationflags=subprocess.CREATE_NO_WINDOW)
    if result.returncode:
        raise RuntimeError(str(log) + "\n" + log.read_text("utf8", errors="replace")[-2200:])


def compile_player(work):
    player = work / "player"
    shutil.copytree(STOCK, player)
    data = player / "DirectorStudio_Data"
    managed = data / "Managed"
    meta = data / "globalgamemanagers"
    old = meta.read_bytes()
    if old.count(b"Director Studio") != 1:
        raise RuntimeError("Expected one Player company string")
    meta.write_bytes(old.replace(b"Director Studio", b"DirectorCPUtest"))
    (data / "app.info").write_text("DirectorCPUtest\n导演片场\n", "utf8")
    cache = work / "cache"
    cache.mkdir()
    generated = work / "sources"
    generated.mkdir()
    inputs = {}
    sources = []
    for name in ("Runtime", "Art"):
        folder = generated / name
        for source in sorted((ROOT / "Assets" / name).rglob("*.cs")):
            raw = source.read_bytes()
            inputs[source.relative_to(ROOT).as_posix()] = hashlib.sha256(raw).hexdigest()
            text = raw.decode("utf-8-sig")
            # Only redirect local filesystem locations and replace the two UI
            # components. Playback, package and evaluation methods are untouched.
            text = text.replace("UnityEngine.Application.persistentDataPath", "Application.persistentDataPath")
            for needle in ("Application.persistentDataPath",
                           "Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments)"):
                text = text.replace(needle, '@"' + str(cache) + '"')
            if source.name == "DirectorApp.cs":
                for ui, sub in (("DirectorWorkbench", "gameObject.AddComponent<ReadbackProbe>();"),
                                ("DirectorDesk", "")):
                    needle = "gameObject.AddComponent<" + ui + ">();"
                    if text.count(needle) != 1:
                        raise RuntimeError("Unexpected UI startup")
                    text = text.replace(needle, sub)
            target = folder / source.relative_to(ROOT / "Assets" / name)
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(text, "utf8")
            sources.append(target)
    for name in ("ReadbackProbe.cs","RelaxProbe.cs","SkeletonProbe.cs"):
        probe = HERE / name
        inputs["probe/"+name] = sha(probe)
        sources.append(shutil.copyfile(probe, generated / probe.name))
    write(work / "sources.json", inputs)
    assembly = managed / "Assembly-CSharp.dll"
    options = ["-nologo", "-nostdlib+", "-target:library", "-langversion:9", "-optimize+", "-parallel-",
               "-define:UNITY_STANDALONE_WIN;UNITY_STANDALONE;UNITY_6000_2_OR_NEWER;UNITY_64;ENABLE_LEGACY_INPUT_MANAGER",
               '-out:"' + str(assembly) + '"']
    options += ['-r:"' + str(p) + '"' for p in sorted(managed.glob("*.dll")) if p != assembly]
    options += ['"' + str(p) + '"' for p in sources]
    (work / "build.rsp").write_text("\n".join(options), "utf8")
    if not os.environ.get("UNITY_EDITOR_DATA"):
        raise RuntimeError("Set UNITY_EDITOR_DATA to the Unity 6.2 Editor/Data directory for this optional probe.")
    command([UNITY / "NetCoreRuntime/dotnet.exe", UNITY / "DotNetSdkRoslyn/csc.dll",
             "-noconfig", "@build.rsp"], work, work / "compile.log")
    return player


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--inputs", type=Path, help="Read 0.directorpack and 1.directorpack here, otherwise run baseline controls.")
    group.add_argument("--windows", action="store_true", help="Compare complete hand retreats with short cutoffs.")
    group.add_argument("--wear-only", type=Path, help="Read one standalone surface grip package.")
    parser.add_argument("--wear", type=Path, help="Additionally read an edited surface grip package.")
    parser.add_argument("--relax", action="store_true", help="Test temporary upper-arm, forearm and wrist keys.")
    parser.add_argument("--lengths", type=int, nargs="+", default=[6,8],
                        help="Complete retreat intervals for --windows, in frames.")
    parser.add_argument("--takes", type=Path, default=CORE / "ensemble02")
    args = parser.parse_args()
    if args.relax and not args.inputs:
        parser.error("--relax requires --inputs with two approved packages")
    if any(not 1 <= n <= 25 for n in args.lengths) or len(set(args.lengths)) != len(args.lengths):
        parser.error("Use distinct lengths within the remaining shot")
    OUT.mkdir(exist_ok=True, parents=True)
    work = Path(tempfile.mkdtemp(prefix="read-" if args.inputs or args.wear_only else "windows-" if args.windows else "base-", dir=OUT))
    print(work, flush=True)
    start = time.monotonic()
    os.environ.update(TMP=str(work), TEMP=str(work), MAP_DIST=str(work), DIRECTOR_CPU_READBACK=str(work),
                      CUDA_VISIBLE_DEVICES="-1", DOTNET_CLI_HOME=str(work), DOTNET_PROCESSOR_COUNT="1",
                      DOTNET_CLI_TELEMETRY_OPTOUT="1", PYTHONDONTWRITEBYTECODE="1")
    jobs = []
    hashes = {}
    def copy_package(source, label, compare=False):
        source = source.resolve(strict=True)
        hashes[str(source)] = sha(source)
        track = source.with_suffix(".frames.json")
        if compare and track.is_file():
            hashes[str(track)] = sha(track)
            shutil.copyfile(track, work / (label + "-expected.json"))
        return str(shutil.copyfile(source, work / (label + ".directorpack")))

    wear = ROOT / "Tools/Guide/练习作品/自选握点·青釉杯.directorpack"
    jobs.append(dict(file=copy_package(wear, "wear"), label="wear", single=True))
    if args.inputs and not args.wear and (args.inputs / "2.directorpack").is_file():
        args.wear = args.inputs / "2.directorpack"
    if args.wear or args.wear_only:
        jobs.append(dict(file=copy_package(args.wear or args.wear_only, "edited", True),
                         label="edited", single=True))
    for index, title in enumerate(() if args.wear_only else ("罗盘", "青釉杯")):
        source = ((args.inputs / f"{index}.directorpack") if args.inputs else
                  ROOT / f"Tools/Verification/PropRecast/{title}·双人交接.directorpack").resolve(strict=True)
        # The Player only reads its local copies. Paths are not taken from the input document.
        package = copy_package(source, str(index), bool(args.inputs))
        ref = json.loads(subprocess.check_output(["node", "--single-threaded", HERE / "reference.mjs",
            (args.takes / f"{index}.moved.take.json").resolve(), (args.takes / f"{index}.original.take.json").resolve()],
            cwd=work))
        write(work / f"{index}-ref.json", ref)
        jobs.append(dict(file=str(package), label=str(index), prop=ref["id"], release=ref["release"],
                         moveZ=ref["moveZ"], controls=not args.inputs, windows=args.windows, lengths=args.lengths,
                         relax=args.relax))
    write(work / "input.json", dict(jobs=jobs))
    stock = STOCK / "DirectorStudio_Data/Managed/Assembly-CSharp.dll"
    hashes[str(stock)] = sha(stock)
    write(work / "checksums.json", hashes)
    player = compile_player(work)
    ready = time.monotonic()
    print("Compiled", round(ready-start, 2), flush=True)
    log = work / "player.log"
    command([player / "DirectorStudio.exe", "-batchmode", "-nographics", "-disable-gpu-skinning",
             "-noaudio", "-job-worker-count", "1", "-logFile", log], player, work / "stdout.log", 720)
    result = log.read_text("utf8", errors="replace")
    if "NullGfxDevice" not in result or "READBACK_COMPLETE" not in result:
        raise RuntimeError("Incomplete or non-CPU run, see " + str(log))
    for path, digest in hashes.items():
        if sha(Path(path)) != digest:
            raise RuntimeError("Source changed during readback " + path)
    write(work / "run.json", dict(buildSeconds=ready-start, playerSeconds=time.monotonic()-ready,
          nullGfx=True, hashesUnchanged=True, player=sha(player / "UnityPlayer.dll"),
          probeAssembly=sha(player / "DirectorStudio_Data/Managed/Assembly-CSharp.dll")))
    if args.windows or args.inputs:
        subprocess.run(["node", "--single-threaded", HERE / "landing.mjs", work, args.takes.resolve()], check=True)
    subprocess.run([sys.executable, "-B", "-X", "utf8", HERE / "summary.py", work], check=True)


if __name__ == "__main__":
    main()
