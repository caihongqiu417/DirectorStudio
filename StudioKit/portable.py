"""Build the Windows kit from a clean, installed and compiled checkout.

python StudioKit/portable.py ROOT OUTPUT.zip NODE.exe LICENSE-Node.txt
"""
import argparse
import json
import os
from pathlib import Path
import tempfile
import zipfile


PREFIX = "DirectorStudio-Kit/"
TREES = ("MapStudio", "NpcSandbox", "SkillStudio", "StudioBridge", "StudioKit")
PACKAGES = ("MapStudio", "MapStudio/physics", "NpcSandbox", "SkillStudio")
SKIP = {".git", ".local", ".cache", "node_modules", "__pycache__", ".venv", "collaboration",
        ".pytest_cache", ".ruff_cache", ".vscode", ".idea", ".npmrc", ".env",
        ".ds_store", "thumbs.db", "nul"}
# The supplied cross-module examples load TypeScript via node --import tsx.
LOADERS = {"tsx", "esbuild", "@esbuild/win32-x64", "get-tsconfig", "resolve-pkg-maps"}
START = """@echo off
setlocal
pushd "%~dp0" || exit /b 1
"runtime\\node.exe" "StudioKit\\launch.mjs"
set "code=%errorlevel%"
popd
if not "%code%"=="0" pause
exit /b %code%
""".replace("\n", "\r\n")


def files(folder):
    """Package sources with their assets and notices. Walk npm packages separately."""
    for parent, folders, names in os.walk(folder):
        base = Path(parent)
        folders[:] = sorted(n for n in folders if n.lower() not in SKIP
                            and not n.lower().startswith((".stage-", ".client-"))
                            and not (base / n).is_symlink() and not os.path.isjunction(base / n))
        for name in sorted(names):
            key = name.lower()
            if (key in SKIP or key.startswith(".env.") or
                    key.endswith((".log", ".pyc", ".tsbuildinfo", ".pem", ".key", ".pfx"))):
                continue
            path = base / name
            if not path.is_symlink():
                yield path


def production(root, module):
    base = root / module
    locked = json.loads((base / "package-lock.json").read_text(encoding="utf-8"))["packages"]
    for rel, meta in sorted(locked.items()):
        if not rel.startswith("node_modules/"):
            continue
        name = rel.rsplit("node_modules/", 1)[1]
        loader = module in {"MapStudio", "SkillStudio"} and name in LOADERS
        if meta.get("dev") and not loader:
            continue
        pkg = base / rel
        if not pkg.resolve().is_relative_to(base.resolve()):
            raise ValueError(f"Package outside installation: {rel}")
        manifest = pkg / "package.json"
        if meta.get("optional") and not manifest.exists() and not loader:
            continue
        if json.loads(manifest.read_text(encoding="utf-8"))["version"] != meta["version"]:
            raise ValueError(f"Reinstall with npm ci in {module}: {rel}")
        yield from files(pkg)


def build(root, output, node, license_file):
    root, output = root.resolve(), output.resolve()
    paths = {}
    version = json.loads((root / "StudioKit/sdk/dist/package.json").read_text(encoding="utf-8"))["version"]
    for name in TREES:
        folder = root / name
        if not folder.is_dir() or output.is_relative_to(folder):
            raise ValueError(f"Missing tree or output inside package: {folder}")
        for path in files(folder):
            if (path.parent == root / "StudioKit/sdk" and path.match("director-studio-sdk-*.tgz")
                    and path.name != f"director-studio-sdk-{version}.tgz"):
                continue
            paths[path.relative_to(root).as_posix()] = path
    for name in PACKAGES:
        for path in production(root, name):
            paths[path.relative_to(root).as_posix()] = path
    paths["runtime/node.exe"] = node
    paths["runtime/LICENSE-Node.txt"] = license_file
    required = {"StudioKit/launch.mjs", "StudioKit/avatars.js", "StudioKit/sdk/dist/play-runtime.js",
                "StudioKit/DirectorStudio-Play.mp4", "StudioKit/showcase/Mountain.directorproject",
                "StudioKit/showcase/Shore.directorproject", "StudioKit/showcase/Environment.directorproject",
                "StudioKit/habitat.js", "StudioKit/sdk/dist/views/habitat.js",
                "StudioBridge/index.mjs", "MapStudio/dist/sdk/index.js",
                "MapStudio/node_modules/tsx/package.json", "MapStudio/physics/core/index.mjs",
                "MapStudio/physics/node_modules/@dimforge/rapier3d-compat/package.json",
                "NpcSandbox/server.mjs", "SkillStudio/dist/main.js", "SkillStudio/public/runtime.wasm",
                "SkillStudio/dist/sdk-package/package.json", "SkillStudio/public/models/sprongmotion.bin"}
    if required - paths.keys():
        raise ValueError(f"Missing kit files: {sorted(required - paths.keys())}")
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=output.parent, delete=False) as temp:
        staged = Path(temp.name)
    try:
        with zipfile.ZipFile(staged, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=2) as z:
            z.writestr(PREFIX + "Start.cmd", START.encode("ascii"))
            z.writestr(PREFIX + "Play.cmd", START.replace('"StudioKit\\launch.mjs"', '"StudioKit\\launch.mjs" --play %*').encode("ascii"))
            for name, path in sorted(paths.items()):
                if path.suffix.lower() in {".mp4", ".webm", ".glb", ".png", ".jpg", ".bin", ".tgz", ".zip"}:
                    with path.open("rb") as stream:
                        if stream.read(32).startswith(b"version https://git-lfs.github"):
                            raise ValueError(f"Unresolved LFS object: {name}")
                z.write(path, PREFIX + name)
        staged.replace(output)
    finally:
        staged.unlink(missing_ok=True)
    print(f"{output}  {len(paths)+1} files, {output.stat().st_size:,} bytes")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("root", "output", "node", "license_file"):
        parser.add_argument(key, type=Path)
    build(**vars(parser.parse_args()))
