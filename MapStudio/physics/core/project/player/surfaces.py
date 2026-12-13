"""Capture actual Unity hands and prop triangles, with and without a release key."""
import argparse
import os
from pathlib import Path
import shutil
import tempfile
import time
from run import compile_player, command, OUT, ROOT, sha, write


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--inputs", type=Path, required=True, help="Approved drop without wrist extension")
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--approved", type=Path, help="Second package directory with the added keys")
    group.add_argument("--keys", type=Path, help="Directory containing the fitted release keys")
    args = parser.parse_args()
    work = Path(tempfile.mkdtemp(dir=OUT, prefix="surface-"))
    print(work, flush=True)
    start = time.monotonic()
    os.environ.update(TMP=str(work), TEMP=str(work), MAP_DIST=str(work), DIRECTOR_CPU_READBACK=str(work),
                      CUDA_VISIBLE_DEVICES="-1", DOTNET_CLI_HOME=str(work), DOTNET_PROCESSOR_COUNT="1",
                      DOTNET_CLI_TELEMETRY_OPTOUT="1", PYTHONDONTWRITEBYTECODE="1")
    jobs, hashes = [], {}
    for index,title in enumerate(("罗盘","青釉杯")):
        initial = ROOT / f"Tools/Verification/PropRecast/{title}·双人交接.directorpack"
        drop = args.inputs / f"{index}.directorpack"
        final = args.approved / f"{index}.directorpack" if args.approved else drop
        for variant,source in zip(("author","direct","soft"),(initial,drop,final)):
            label = f"{index}-{variant}"
            source = source.resolve(strict=True)
            hashes[str(source)] = sha(source)
            append = variant=="soft" and bool(args.keys)
            if append:
                key = (args.keys/f"{index}-pose-100-6.key.json").resolve(strict=True)
                hashes[str(key)] = sha(key)
                shutil.copyfile(key,work/(label+".key.json"))
            local = shutil.copyfile(source,work/(label+".directorpack"))
            jobs.append(dict(file=str(local),label=label,surfaces=True,append=append))
    write(work/"input.json",dict(jobs=jobs))
    write(work/"sources-packages.json",hashes)
    player = compile_player(work)
    ready = time.monotonic()
    log = work/"player.log"
    command([player / "DirectorStudio.exe", "-batchmode", "-nographics", "-disable-gpu-skinning",
             "-noaudio", "-job-worker-count", "1", "-logFile", log], player, work/"stdout.log",720)
    logs = log.read_text("utf8",errors="replace")
    assert "NullGfxDevice" in logs and "READBACK_COMPLETE" in logs
    assert all(sha(Path(file))==digest for file,digest in hashes.items())
    write(work/"run.json",dict(nullGfx=True,buildSeconds=ready-start,playerSeconds=time.monotonic()-ready,
                              packageHashesUnchanged=True,appendInMemory=bool(args.keys)))


if __name__ == "__main__":
    main()
