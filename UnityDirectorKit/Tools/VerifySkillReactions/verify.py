"""Build the normal Windows client with an opt-in probe; compare two real Player processes."""
import argparse
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
from PIL import Image,ImageChops,ImageStat

here=Path(__file__).resolve().parent
root=here.parents[1]
p=argparse.ArgumentParser()
p.add_argument("--unity",required=True,type=Path)
p.add_argument("--host",type=Path)
a=p.parse_args()
host=a.host.resolve() if a.host else Path(tempfile.mkdtemp(prefix="director-reactions-"))
assets=host/"Assets";assets.mkdir(exist_ok=True,parents=True)
shutil.copy2(here/"ReactionProbe.cs.txt",assets/"ReactionProbe.cs")
out=host/"Out/Responses/Director.exe";evidence=host/"Out/reaction-evidence"
evidence.mkdir(parents=True,exist_ok=True)
subprocess.run([sys.executable,root/"Tools/build_client.py","--host",host,"--unity",a.unity,"--out",out],check=True)
for mode in ("author","reopen"):
    subprocess.run([out,"-batchmode","-force-d3d11","-reaction-pass",mode,"-evidence",evidence,
                    "-logFile",host/("Out/response-"+mode+".log"),"-director-workspace",evidence/"workspace"],
                   check=True,timeout=180)
def read(label): return json.loads((evidence/(label+".json")).read_text(encoding="utf8"))
author,other=read("author"),read("reopen")
assert author["frames"]==other["frames"]
frames=evidence/"frames"
assert len(list(frames.glob("*.jpg")))==125
im=Image.open(frames/"0053.jpg").convert("RGB")
diff=ImageStat.Stat(ImageChops.difference(im,Image.open(evidence/"reopen-f53.jpg").convert("RGB"))).mean
assert max(diff)<1.2,diff
subprocess.run(["ffmpeg","-y","-v","error","-framerate","24","-i",frames/"%04d.jpg","-frames:v","125",
                "-c:v","libx264","-pix_fmt","yuv420p","-crf","17","-movflags","+faststart",evidence/"轻重受击与落空.mp4"],check=True)
(evidence/"comparison.json").write_text(json.dumps({"samples":len(author["frames"]),"identical_per_actor_rows":True,
    "reopen_f53_mean_rgb8_abs_difference":diff,"frames":125,"fps":24,"size":im.size},indent=2))
print(evidence,flush=True)
