"""Build an isolated HDRP 17.2 Win64 probe and validate images read back by its Player."""
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys


HERE = Path(__file__).resolve().parent


def build(host, editor):
    for name in ("Assets/Editor", "Packages", "ProjectSettings", "Out"):
        (host / name).mkdir(parents=True, exist_ok=True)
    for source, destination in (
        ("FilmProbe.cs.txt", "Assets/FilmProbe.cs"),
        ("FilmBuild.cs.txt", "Assets/Editor/FilmBuild.cs"),
    ):
        shutil.copy2(HERE / source, host / destination)
    packages = {"com.unity.render-pipelines.high-definition": "17.2.0",
                "com.unity.modules.imageconversion": "1.0.0",
                "com.unity.modules.jsonserialize": "1.0.0"}
    (host / "Packages/manifest.json").write_text(json.dumps({"dependencies": packages}, indent=2),
                                                encoding="utf-8")
    (host / "ProjectSettings/ProjectVersion.txt").write_text("m_EditorVersion: 6000.2.6f2\n", encoding="utf-8")
    env = os.environ.copy()
    env.setdefault("ALLUSERSPROFILE", env.get("PROGRAMDATA", r"C:\ProgramData"))
    log = host / "Out" / "hdrp-build.log"
    subprocess.run([editor, "-batchmode", "-quit", "-force-d3d12", "-buildTarget", "Win64",
                    "-projectPath", host, "-executeMethod", "FilmBuild.Run", "-logFile", log],
                   env=env, check=True, timeout=5400)


def run_in_desktop(command):
    # An optional separate Windows desktop keeps the test window away from active editing.
    import ctypes
    import win32process
    import win32event

    name = "FilmProbe-" + str(os.getpid())
    user32 = ctypes.WinDLL("user32", use_last_error=True)
    user32.CreateDesktopW.argtypes = [ctypes.c_wchar_p, ctypes.c_wchar_p, ctypes.c_void_p, ctypes.c_uint,
                                     ctypes.c_uint, ctypes.c_void_p]
    user32.CreateDesktopW.restype = ctypes.c_void_p
    user32.CloseDesktop.argtypes = [ctypes.c_void_p]
    desktop = user32.CreateDesktopW(name, None, None, 0, 0x1ff, None)
    if not desktop:
        raise ctypes.WinError(ctypes.get_last_error())
    try:
        info = win32process.STARTUPINFO()
        info.lpDesktop = name
        process, thread, _, _ = win32process.CreateProcess(None, subprocess.list2cmdline(command), None, None,
                                                          False, 0, None, str(Path(command[0]).parent), info)
        thread.Close()
        try:
            if win32event.WaitForSingleObject(process, 360000) != 0:
                win32process.TerminateProcess(process, 2)
                raise TimeoutError("The film probe did not finish")
            status = win32process.GetExitCodeProcess(process)
            if status:
                raise subprocess.CalledProcessError(status, command)
        finally:
            process.Close()
    finally:
        user32.CloseDesktop(desktop)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--host", required=True, type=Path, help="Dedicated scratch Unity project")
    parser.add_argument("--editor", type=Path, help="Unity 6000.2.6f2 Editor executable")
    parser.add_argument("--skip-build", action="store_true", help="Repeat using this host's existing Player")
    parser.add_argument("--private-desktop", action="store_true", help="Requires pywin32")
    args = parser.parse_args()
    host = args.host.resolve()
    if not args.skip_build:
        if not args.editor:
            parser.error("--editor is required to build")
        if (host / "Assets").is_dir() and not (host / "Assets/FilmProbe.cs").is_file() and any((host / "Assets").iterdir()):
            parser.error("Supply a new scratch host, or reuse a previous film probe host")
        build(host, args.editor.resolve())
    player = host / "Out/Player/Film.exe"
    command = list(map(str, [player, "-force-d3d12", "-screen-fullscreen", "0", "-screen-width", "640",
                             "-screen-height", "360", "-logFile", host / "Out/player.log"]))
    # The Editor may build in batch mode. The Player must actually draw camera frames.
    if args.private_desktop:
        run_in_desktop(command)
    else:
        subprocess.run(command, check=True, cwd=player.parent, timeout=360)
    evidence = player.parent / "Evidence"
    subprocess.run([sys.executable, HERE / "inspect_frames.py", evidence], check=True)
    print(evidence, flush=True)


if __name__ == "__main__":
    main()
