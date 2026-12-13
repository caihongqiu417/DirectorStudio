"""Invoke an installed llama.cpp completion tool in a short-lived CPU-only process.

On Windows distributions that ship the tool implementation DLL, use the same entry point as its CLI.
The caller supplies model/tool locations via environment. This does not start a listener.
"""
import ctypes
import os
from pathlib import Path
import subprocess
import sys


def main():
    home = Path(os.environ["AVCHECK_LLAMA_DIR"]).resolve()
    exe = home / ("llama-completion.exe" if os.name == "nt" else "llama-completion")
    args = sys.argv[1:]
    if exe.is_file():
        return subprocess.run([str(exe), *args], check=False).returncode
    if os.name != "nt":
        raise FileNotFoundError(exe)
    with os.add_dll_directory(str(home)):
        os.environ["PATH"] = str(home) + os.pathsep + os.environ.get("PATH", "")
        dll = ctypes.CDLL(str(home / "llama-completion-impl.dll"))
        entry = getattr(dll, "?llama_completion@@YAHHPEAPEAD@Z")
        entry.argtypes = [ctypes.c_int, ctypes.POINTER(ctypes.c_char_p)]
        entry.restype = ctypes.c_int
        encoded = [str(exe).encode("utf-8"), *[a.encode("utf-8") for a in args]]
        argv = (ctypes.c_char_p * (len(encoded) + 1))(*encoded, None)
        return entry(len(encoded), argv)


if __name__ == "__main__":
    sys.exit(main())
