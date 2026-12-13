"""Shared SI units and read-only locations for the handoff experiment."""
from pathlib import Path
import json, os, sys

HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[3]
OUT=Path(os.environ["MAP_DIST"]).resolve()
if OUT != (Path.home()/"Documents/ZaojingReview/CinePhysics-1213/grasp/skin").resolve():
    raise ValueError("Set MAP_DIST to the private grasp/skin review folder")
OUT.mkdir(exist_ok=True,parents=True)
SOURCE=ROOT/"Evidence/PropRecastVerified"
BASE=OUT.parents[1]/"core/handoff"
RUN=BASE/"run-4rCokN"
SOLVE=BASE/"solve-is8bedda"
REVERSED={"reverse","rewind"}
REFLECTED={"mirror","swap"}
MISSED={"moved","miss"}
GEOMETRY={"mirror":"final","moved":"final","swap":"swept","miss":"swept"}
sys.path.insert(0,str(HERE.parent))
def load(path):
    return json.loads(path.read_text("utf-8-sig"))

def save(name,data):
    (OUT/name).write_text(json.dumps(data,ensure_ascii=False,allow_nan=False),encoding="utf8")
