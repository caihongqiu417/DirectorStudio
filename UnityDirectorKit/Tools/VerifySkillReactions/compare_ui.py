"""Compare the two full recordings saved by the normal workbench and its single edited skill asset."""
import argparse
import json
from pathlib import Path
import shutil
import subprocess
import numpy as np
from PIL import Image

p=argparse.ArgumentParser()
p.add_argument("sdk_evidence",type=Path)
p.add_argument("workspace",type=Path)
p.add_argument("out",type=Path)
args=p.parse_args()
project=next(args.workspace.glob("*.director.json"))
before=json.loads((args.sdk_evidence/project.name).read_text(encoding="utf8"))
after=json.loads(project.read_text(encoding="utf8"))
a=before["skills"]["skills"][0].pop("reaction");b=after["skills"]["skills"][0].pop("reaction")
assert before==after
assert a!=b and b["style"]==2 and b["pose"]==4
folders=sorted((args.workspace/"预演").iterdir())[-2:]
frames=[sorted(folder.glob("*.jpg")) for folder in folders]
assert len(frames[0])==len(frames[1])==125
args.out.mkdir(exist_ok=True,parents=True)
maes=[]
for i,(first,second) in enumerate(zip(*frames)):
    x=np.asarray(Image.open(first)).astype(np.int16)
    y=np.asarray(Image.open(second)).astype(np.int16)
    maes.append(float(np.abs(x-y).mean()))
assert max(maes)<1.2
base=Image.open(args.sdk_evidence/"frames/0017.jpg")
edited=Image.open(frames[0][17])
assert edited.size==base.size
shutil.copy2(project,args.out/"受击排演-编辑后.director.json")
subprocess.run(["ffmpeg","-y","-v","error","-framerate","24","-i",folders[0]/"%05d.jpg","-frames:v","125",
                "-c:v","libx264","-pix_fmt","yuv420p","-crf","17","-movflags","+faststart",args.out/"工作台调整后-原速.mp4"],check=True)
(args.out/"UI对照.json").write_text(json.dumps({"before":a,"after":b,"other_project_fields_identical":True,
    "reopened_frames":len(maes),"max_frame_mean_rgb8_error":max(maes),"all_frames_mean_rgb8_error":float(np.mean(maes))},indent=2))
