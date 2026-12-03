"""python Native/Master/verify.py Evidence/Master (OpenEXR >=3.3 and NumPy)"""
import hashlib
import json
import sys
import wave
from pathlib import Path

import numpy as np
import OpenEXR

root = Path(sys.argv[1]).resolve()
full, resumed = root / "continuous", root / "resumed"
manifest = json.loads((full / "sequence.json").read_text("utf-8"))
assert manifest == json.loads((resumed / "sequence.json").read_text("utf-8"))
assert manifest["fpsNumerator"] == 29 and manifest["fpsDenominator"] == 1

def sha(file):
    return hashlib.sha256(file.read_bytes()).hexdigest()

frames = []
digests = set()
for i in range(12):
    name = f"{i:08}.exr"
    a, b = full / "frames" / name, resumed / "frames" / name
    for f in (a, b):
        assert sha(f) == (f.parent.parent / "checksums" / (name + ".sha256")).read_text("utf-8")
    with OpenEXR.File(str(a), separate_channels=True) as fa, OpenEXR.File(str(b), separate_channels=True) as fb:
        assert fa.header()["compression"] == OpenEXR.ZIP_COMPRESSION
        assert set(fa.channels()) == set(fb.channels()) == {"R", "G", "B", "A"}
        rgba = np.stack([fa.channels()[c].pixels for c in "RGBA"])
        other = np.stack([fb.channels()[c].pixels for c in "RGBA"])
        assert rgba.dtype == other.dtype == np.float16 and rgba.shape == (4, 90, 160)
        assert np.isfinite(rgba).all() and np.all(rgba[3] == 1)
        assert np.array_equal(rgba.view("uint16"), other.view("uint16")), f"第 {i} 帧像素不一致"
        pixel_hash = hashlib.sha256(rgba.tobytes()).hexdigest()
        digests.add(pixel_hash)
        frames.append(dict(frame=i, halfPixelSha256=pixel_hash, max=float(rgba[:3].max()),
                           min=float(rgba[:3].min()), fileBytes=a.stat().st_size,
                           sameFileBytes=sha(a) == sha(b)))

assert len(digests) == 12 and max(item["max"] for item in frames) > 1
assert sha(full / "mix.wav") == sha(resumed / "mix.wav")
with wave.open(str(resumed / "mix.wav"), "rb") as w:
    assert (w.getnchannels(), w.getsampwidth(), w.getframerate()) == (2, 2, 48000)
    pcm = np.frombuffer(w.readframes(w.getnframes()), dtype="<i2").reshape(-1, 2)
assert (pcm[:, 0] == pcm[:, 1]).all()
nonzero = np.flatnonzero(pcm[:, 0])
assert len(pcm) == 12 * 48000 // 29
assert nonzero[0] == 3 * 48000 // 29 and nonzero[-1] == 8 * 48000 // 29 - 1
srt = (resumed / "captions.srt").read_text("utf-8")
assert "00:00:00,103 --> 00:00:00,276" in srt and "现在开始。" in srt
assert sha(full / "captions.srt") == sha(resumed / "captions.srt")
assert all((root / (stage + ".log")).read_text() == "PASS" for stage in ("interrupt", "resume", "continuous", "reject"))
report = dict(result="PASS", decoder="OpenEXR "+OpenEXR.__version__, format="RGBA float16, ZIP (16 scanlines), scene-linear",
              uniqueFrames=len(digests), identicalPixelFrames=len(frames), pauseAfterFrames=4, resumedAt=4,
              audio=dict(rate=48000, channels=2, bits=16, totalSampleFrames=len(pcm),
                         firstAudibleSample=int(nonzero[0]), lastAudibleSample=int(nonzero[-1]), sha256=sha(full / "mix.wav")),
              srt=srt, frames=frames)
(root / "verification.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
print(report["result"], report["identicalPixelFrames"], report["audio"])
