"""原速同机位并排，提供源帧号供循环复查。"""
import argparse
import os
from pathlib import Path
import subprocess

p=argparse.ArgumentParser()
p.add_argument("before",type=Path)
p.add_argument("after",type=Path)
p.add_argument("output",type=Path)
p.add_argument("--takes",nargs="+",default=["Sintel-studio","Sintel-slope","Sintel-jump"])
p.add_argument("--baseline",type=int,default=7)
args=p.parse_args()
args.output.mkdir(parents=True,exist_ok=True)
for take in args.takes:
    a=args.before.resolve()/"film"/take/"%03d.png"
    b=args.after.resolve()/"film"/take/"%03d.png"
    filters=("[0:v]drawtext=fontfile=arial.ttf:text='%02d   F%%{n}':x=12:y=10:fontsize=18:fontcolor=white:box=1:boxcolor=black@0.6[l];"%args.baseline+
             "[1:v]drawtext=fontfile=arial.ttf:text='Candidate   F%{n}':x=12:y=10:fontsize=18:fontcolor=white:box=1:boxcolor=black@0.6[r];"
             "[l][r]hstack=inputs=2")
    subprocess.run(["ffmpeg","-nostdin","-y","-loglevel","error","-framerate","24","-i",str(a),
        "-framerate","24","-i",str(b),"-filter_complex",filters,"-c:v","libx264","-crf","17","-pix_fmt","yuv420p",
        "-movflags","+faststart",str(args.output.resolve()/(take+"-24fps.mp4"))],check=True,cwd=Path(os.environ["WINDIR"])/"Fonts")
