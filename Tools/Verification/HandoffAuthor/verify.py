"""通过独立 Windows Player 的实际工作台和作品接口，检查交接草案与一次撤销。"""
import json
import os
from pathlib import Path
import runpy
import tempfile

tool = Path(__file__).resolve().parent
root = tool.parents[2]
out = root / "Evidence/HandoffAuthor"
out.mkdir(parents=True, exist_ok=True)
test = runpy.run_path(str(root / "Tools/Verification/PoseTiming/verify.py"))
doc = json.loads((root / "Assets/StreamingAssets/Examples/TwoHands.director").read_text("utf-8-sig"))
doc["props"] = [p for p in doc["props"] if p["id"] == "parcel"]
doc["contacts"], doc["handoffs"] = [], []
with tempfile.TemporaryDirectory(prefix="DirectorHandoffAuthor-") as tmp:
    tmp = Path(tmp)
    src = tmp / "source.director"
    src.write_text(json.dumps(doc, ensure_ascii=False), "utf-8")
    exe = test["private_player"](root / "Build/Windows/DirectorStudio.exe", tmp,
                                 Path("D:/ProgramFiles/Unity6.2/Editor/Data"), tool / "HandoffAuthorProbe.cs")
    test["command"](exe, [src], out / "Player.log", dict(os.environ, HANDOFF_AUTHOR_OUTPUT=str(out)))
assert "HANDOFF_AUTHOR_PASS" in (out / "Player.log").read_text("utf-8-sig")
print(out / "双人交接.director")
