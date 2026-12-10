"""Compare real skin, frozen geometry, an empty frame, and a seek to the beginning."""
import argparse
import json
from pathlib import Path
import subprocess

import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import binary_dilation, binary_erosion


CREDIT = ("Einar Rig (CC-BY) Blender Foundation | studio.blender.org  /  "
          "Quaternius Universal Animation Library (CC0). Retargeted animation and HDRP/Lit adaptation.")


def read(folder, name):
    return np.asarray(Image.open(folder / (name + ".png")).convert("RGB")).astype(np.int16)


def iou(a, b):
    return float((a & b).sum() / (a | b).sum())


def contour_score(a, b):
    edge_a, edge_b = a ^ binary_erosion(a), b ^ binary_erosion(b)
    precision = (edge_a & binary_dilation(edge_b, iterations=2)).sum() / edge_a.sum()
    recall = (edge_b & binary_dilation(edge_a, iterations=2)).sum() / edge_b.sum()
    return float(2 * precision * recall / (precision + recall))


def margins(mask):
    y, x = np.where(mask)
    height, width = mask.shape
    return [x.min(), y.min(), width - 1 - x.max(), height - 1 - y.max()]


def save_sheet(path, panels):
    height, width = panels[0][1].shape[:2]
    sheet = Image.new("RGB", (len(panels)*width, height+53), (20, 21, 26))
    draw = ImageDraw.Draw(sheet)
    for index, (title, pixels) in enumerate(panels):
        sheet.paste(Image.fromarray(pixels.astype("uint8")), (index*width, 30))
        draw.text((index*width+9, 8), title, fill="white")
    draw.text((9, height+35), CREDIT, fill="white")
    sheet.save(path, quality=93)


def overlay(first, second):
    result = np.zeros((*first.shape, 3), dtype=np.uint8)
    result[first & second] = (225, 228, 230)
    result[first & ~second] = (38, 174, 211)
    result[second & ~first] = (248, 140, 48)
    return result


def measure(folder):
    data = json.loads((folder / "skin.json").read_text())
    assert not data.get("error") and data["runnerRT"] and data["assetRT"] and data["volumeActive"]
    rows, count = data["frames"], data["sourceFrames"]
    empty = read(folder, "absent")
    native = [read(folder, row["image"]) for row in rows[:count]]

    def visible(frame):
        return np.max(np.abs(frame-empty), axis=2) > 12

    masks = [visible(frame) for frame in native]
    changed = int(np.argmin([iou(masks[0], mask) for mask in masks]))
    checks = []
    frozen_masks = {}
    for row in rows:
        if not row["image"].startswith("baked-"):
            continue
        index = row["sourceFrame"]
        frozen = read(folder, row["image"])
        mask = visible(frozen)
        frozen_masks[index] = mask
        checks.append({"frame": index, "nativePixels": int(masks[index].sum()),
                       "bakedPixels": int(mask.sum()), "nativeToBakedSilhouetteIoU": iou(masks[index], mask),
                       "nativeToBakedContourF1_2px": contour_score(masks[index], mask),
                       "frozenImageMeanAbsRGB8": float(np.abs(frozen-native[index]).mean())})
    assert set(frozen_masks) == {0, count//2, count-1}
    assert all(row["completed"] and row["firstIteration"] == 1 and row["lastIteration"] == data["spp"]
               and row["subframes"] == data["spp"] for row in rows)
    poses = np.array([[row["rootPosition"][axis] for axis in "xyz"] for row in rows[:count]])
    frame_margins = np.array([margins(mask) for mask in masks])
    diff = np.abs(read(folder, "return00")-native[0])
    metrics = {
        "frames": count, "gpu": data["gpu"], "samplesPerFrame": data["spp"],
        "nativeVertices": data["vertices"], "skinParts": data["skinParts"],
        "maxDisplacementMeters": max(r["maxVertexDelta"] for r in rows[:count]),
        "maxRmsDisplacementMeters": max(r["rmsVertexDelta"] for r in rows[:count]),
        "rootTranslationDriftMeters": float(np.linalg.norm(poses-poses[0], axis=1).max()),
        "maxSilhouetteChangeFrame": changed, "startVsChangedIoU": iou(masks[0], masks[changed]),
        "startVsChangedDifferentMaskPixels": int((masks[0] ^ masks[changed]).sum()),
        "minSilhouettePixels": int(min(m.sum() for m in masks)),
        "maxSilhouettePixels": int(max(m.sum() for m in masks)), "frozenChecks": checks,
        "returnVsStartMeanAbsRGB8": float(diff.mean()), "returnVsStartMaxChannel": int(diff.max()),
        "returnGeometryDeltaMeters": rows[-1]["maxVertexDelta"], "fullClipWallSeconds": data["fullClipWallSeconds"],
        "outputFPS": data["outputFramesPerSecond"], "minimumFrameMarginsLTRB": frame_margins.min(axis=0).tolist(),
        "edgeTouchFrames": np.where(frame_margins.min(axis=1) == 0)[0].tolist()}
    (folder / "skin-pixels.json").write_text(json.dumps(metrics, indent=2), encoding="utf-8")
    save_sheet(folder / "Einar-poses.jpg",
               [(f"Einar / frame {i} / {rows[i]['seconds']:.3f} s", native[i]) for i in (0, changed, count-1)])
    mid = count//2
    save_sheet(folder / "Einar-masks.png", [
        ("Actual native skin / frame 0", overlay(masks[0], masks[0])),
        (f"Frame 0 (blue) vs. frame {changed} (orange); white = both", overlay(masks[0], masks[changed])),
        (f"Native (blue) vs. frozen mesh (orange) / frame {mid}", overlay(masks[mid], frozen_masks[mid]))])
    subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-framerate", "24", "-i",
                    folder / "motion/%04d.png", "-frames:v", str(count), "-c:v", "libx264", "-crf", "15",
                    "-pix_fmt", "yuv420p", "-metadata", "artist=Blender Foundation / Quaternius",
                    "-metadata", "comment="+CREDIT+" https://studio.blender.org/characters/einar/v1/ "
                    "https://creativecommons.org/licenses/by/4.0/", folder / "Einar-Sweep.mp4"], check=True)
    print(json.dumps(metrics, ensure_ascii=False))
    assert metrics["maxDisplacementMeters"] > .1 and metrics["maxRmsDisplacementMeters"] > .01
    assert metrics["rootTranslationDriftMeters"] < .001 and metrics["minSilhouettePixels"] > 4000
    assert metrics["startVsChangedDifferentMaskPixels"] > 1000 and frame_margins.min() >= 5
    assert all(p["nativeToBakedSilhouetteIoU"] > .93 and p["nativeToBakedContourF1_2px"] > .92 for p in checks)
    assert diff.mean() < 1.25 and metrics["returnGeometryDeltaMeters"] < .001


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("evidence", type=Path)
    measure(parser.parse_args().evidence)
