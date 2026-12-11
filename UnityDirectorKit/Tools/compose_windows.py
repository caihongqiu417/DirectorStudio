"""Build the full Windows workbench from the standalone client and the optional Film add-on."""
import argparse
import hashlib
import os
from pathlib import Path, PurePosixPath
import tempfile
from zipfile import ZIP_DEFLATED, ZipFile


def copy_entries(source, destination, prefix, output_prefix, expected):
    for item in source.infolist():
        if item.is_dir():
            continue
        path = PurePosixPath(item.filename)
        if not item.filename.startswith(prefix) or ".." in path.parts or path.is_absolute() or "\\" in item.filename:
            raise ValueError(f"Unexpected archive path: {item.filename}")
        name = output_prefix + item.filename
        if name in expected:
            raise ValueError(f"Both archives provide {name}")
        digest = hashlib.sha256()
        with source.open(item) as src, destination.open(name, "w", force_zip64=True) as dst:
            while chunk := src.read(1024 * 1024):
                digest.update(chunk)
                dst.write(chunk)
        expected[name] = digest.hexdigest()


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--client", required=True, type=Path)
    cli.add_argument("--film", required=True, type=Path)
    cli.add_argument("--out", required=True, type=Path)
    args = cli.parse_args()
    if args.out.resolve() in {args.client.resolve(), args.film.resolve()}:
        cli.error("The full bundle must have a separate output file")
    args.out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=args.out.parent, delete=False) as temp:
        pending = Path(temp.name)
    root = "导演工作台/"
    expected = {}
    try:
        with ZipFile(args.client) as client, ZipFile(args.film) as film:
            for required in ("Director.exe", "启动.cmd", "Director_Data/boot.config"):
                client.getinfo(root + required)
            for required in ("Film/DirectorFilm.exe", "Film/DirectorFilm_Data/boot.config", "Film/UnityPlayer.dll"):
                film.getinfo(required)
            if any(item.startswith(root + "Film/") for item in client.namelist()):
                raise ValueError("The client input already contains the Film add-on")
            with ZipFile(pending, "w", compression=ZIP_DEFLATED, compresslevel=5) as full:
                copy_entries(client, full, root, "", expected)
                copy_entries(film, full, "Film/", root, expected)
        with ZipFile(pending) as encoded:
            if set(expected) != set(encoded.namelist()):
                raise ValueError("Composition changed the inventory")
            for name, sha in expected.items():
                with encoded.open(name) as file:
                    if hashlib.file_digest(file, "sha256").hexdigest() != sha:
                        raise ValueError(f"Composition changed {name}")
        os.replace(pending, args.out)
    finally:
        pending.unlink(missing_ok=True)
    with args.out.open("rb") as complete:
        print(f"{args.out}: {len(expected)} files; {hashlib.file_digest(complete, 'sha256').hexdigest()}")


if __name__ == "__main__":
    main()
