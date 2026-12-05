"""Prepare the film's textures and launch its original rig in Blender background mode."""

from pathlib import Path
import argparse
import hashlib
import json
import shutil
import subprocess
import numpy as np
from PIL import Image

TOOLS = Path(__file__).resolve().parent


def bake_roots(output, texture_folder):
    image = Image.open(texture_folder / "sintel_skin_diff.png").convert("RGB")
    image.thumbnail((4096, 4096), Image.Resampling.LANCZOS)
    base = np.asarray(image).copy()
    h, w = base.shape[:2]
    mask = np.asarray(
        Image.open(texture_folder / "sintel_hair_shadow.png").convert("L")
    )
    layer = np.zeros((h, w), dtype="uint8")
    uv = np.load(output / "head-uv.npz")
    dest = uv["UVTexAll"]
    src = uv["UVTexHair"]
    for tri, hair in zip(dest, src):
        tri = tri * np.array([w, -h]) + np.array([-0.5, h - 0.5])
        l, t = np.maximum(np.floor(tri.min(axis=0)).astype(int), [0, 0])
        r, b = np.minimum(np.ceil(tri.max(axis=0)).astype(int), [w - 1, h - 1])
        if l > r or t > b:
            continue
        pts = tri - tri[0]
        det = pts[1, 0] * pts[2, 1] - pts[2, 0] * pts[1, 1]
        if abs(det) < 1e-5:
            continue
        yy, xx = np.mgrid[t : b + 1, l : r + 1]
        xx = xx - tri[0, 0]
        yy = yy - tri[0, 1]
        a = (xx * pts[2, 1] - yy * pts[2, 0]) / det
        bary = (yy * pts[1, 0] - xx * pts[1, 1]) / det
        inside = (a >= -0.0001) & (bary >= -0.0001) & (a + bary <= 1.0001)
        sample = (
            hair[0]
            + a[..., None] * (hair[1] - hair[0])
            + bary[..., None] * (hair[2] - hair[0])
        )
        x = np.clip(
            np.rint(sample[:, :, 0] * (mask.shape[1] - 1)).astype(int),
            0,
            mask.shape[1] - 1,
        )
        y = np.clip(
            np.rint((1 - sample[:, :, 1]) * (mask.shape[0] - 1)).astype(int),
            0,
            mask.shape[0] - 1,
        )
        region = layer[t : b + 1, l : r + 1]
        region[inside] = mask[y[inside], x[inside]]
    alpha = layer[:, :, None].astype("f") / 255
    # The original scalp mask lives on a separate UV set. Deposit the roots below the visible strands.
    color = np.array((79.0, 41.0, 29.0))
    base = np.rint((1 - 0.92 * alpha) * base + 0.92 * alpha * color).astype("uint8")
    Image.fromarray(base).save(
        output / "maps/sintel_skin_diff.png.jpg", quality=94, subsampling=0
    )


def prepare_maps(texture_folder, output):
    materials = json.loads((TOOLS / "material_slots.json").read_text(encoding="utf8"))
    sources = {row[0] for layers in materials.values() for row in layers}
    sources.update(
        [
            "sintel_skin_diff.png",
            "sintel_skin_bmp.png",
            "sintel_sweater_normal.png",
            "sintel_eyeball_diff.png",
        ]
    )
    maps = output / "maps"
    maps.mkdir(parents=True, exist_ok=True)
    for name in sorted(sources):
        image = Image.open(texture_folder / name).convert("RGB")
        limit = 4096 if name == "sintel_skin_diff.png" else 2048
        image.thumbnail((limit, limit), Image.Resampling.LANCZOS)
        image.save(maps / (name + ".jpg"), quality=92, subsampling=0)
        if name == "sintel_skin_bmp.png":
            height = np.asarray(image.convert("L"), dtype=np.float32) / 255
            dy, dx = np.gradient(height)
            normal = np.stack((-5 * dx, 5 * dy, np.ones_like(dx)), axis=-1)
            normal /= np.linalg.norm(normal, axis=-1, keepdims=True)
            Image.fromarray(np.round((normal * 0.5 + 0.5) * 255).astype("uint8")).save(
                maps / "skin-normal.png"
            )


def convert(args):
    source, output = args.source.resolve(), args.out.resolve()
    if (
        hashlib.sha256(source.read_bytes()).hexdigest()
        != "fbe9d1c11f63d7bd9fba7057a29e90434f8c41b44884c8b11a87da82cfa0b580"
    ):
        raise ValueError("请选择 Sintel DATA DVD 上的 pro/chars/sintel.blend。")
    output.mkdir(parents=True, exist_ok=True)

    def run_blender(script):
        subprocess.run(
            [
                args.blender,
                "-b",
                "--disable-autoexec",
                source,
                "--python-exit-code",
                "1",
                "-P",
                TOOLS / script,
                "--",
                output,
            ],
            check=True,
        )

    run_blender("extract_scalp_uv.py")
    prepare_maps(source.parent / "textures", output)
    bake_roots(output, source.parent / "textures")
    run_blender("export_sintel.py")
    project = json.loads((TOOLS / "旅行装试镜.director").read_text(encoding="utf8"))
    config = json.loads((output / "Sintel.json").read_text(encoding="utf8"))
    models = output / "Models"
    models.mkdir(exist_ok=True)
    project["importedCast"][1] = config
    project["actors"][1]["asset"] = config["asset"]
    einar = TOOLS.parents[3] / "Assets/StreamingAssets/Casting/Einar/Einar.glb"
    for actor, file in zip(project["importedCast"], [einar, output / "Sintel.glb"]):
        digest = hashlib.sha256(file.read_bytes()).hexdigest()
        if actor["asset"] != "castglb:" + digest:
            raise ValueError("The model does not match its casting entry: " + str(file))
        shutil.copyfile(file, models / (digest + ".glb"))
    (output / "旅行装试镜.director").write_text(
        json.dumps(project, ensure_ascii=False, indent=2), encoding="utf8"
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--blender", required=True)
    parser.add_argument("--source", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    convert(parser.parse_args())
