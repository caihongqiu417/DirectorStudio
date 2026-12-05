"""需要实际的 llama.cpp/OpenAI 兼容服务，本例模型别名为 director-local。"""
import os
from pathlib import Path
import runpy
import shutil
import sys
import tempfile

tool=Path(__file__).resolve().parent
root=tool.parents[2]
out=root/"Evidence/DirectorRetake"
out.mkdir(exist_ok=True,parents=True)
lib=runpy.run_path(str(root/"Tools/Verification/PoseTiming/verify.py"))
with tempfile.TemporaryDirectory(prefix="DirectorRetakeModel-") as temp:
    work=Path(temp)
    exe=lib["private_player"](root/"Build/Windows/DirectorStudio.exe",work,Path("D:/ProgramFiles/Unity6.2/Editor/Data"),tool/"RetakeProbe.cs")
    src=work/"body.director"
    shutil.copyfile(root/"Assets/StreamingAssets/Examples/LayerRehearsal.director",src)
    lib["command"](exe,[src],out/"probe.log",dict(os.environ,DIRECTOR_TEST_MODEL_ENDPOINT=sys.argv[1],DIRECTOR_RETAKE_OUTPUT=str(out)))
assert "RETAKE_MODEL_PASS" in (out/"probe.log").read_text("utf-8-sig")
print(out/"本地模型实测.txt")
