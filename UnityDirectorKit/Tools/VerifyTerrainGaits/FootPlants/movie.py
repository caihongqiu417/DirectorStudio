"""Assemble 97 work-clock frames from each of the four independently rendered cameras."""
import json
import os
from pathlib import Path
import subprocess
import sys
from PIL import Image,ImageDraw,ImageFont

root=Path(sys.argv[1])
rows=json.loads((root/"result.json").read_bytes())["rows"]
font=ImageFont.truetype(str(Path(os.environ["WINDIR"])/"Fonts/msyh.ttc"),18)
video=root/"FootPlants-24fps.mp4"
process=subprocess.Popen(["ffmpeg","-v","error","-y","-f","rawvideo","-pix_fmt","rgb24","-s","1280x796","-framerate","24",
                          "-i","pipe:0","-c:v","libx264","-crf","17","-pix_fmt","yuv420p","-movflags","+faststart",
                          "-metadata","comment=Einar Rig (CC BY 4.0), Blender Foundation; KayKit Adventurers (CC0), Kay Lousberg; CMU Graphics Lab, NSF EIA-0196217; Quaternius (CC0)",
                          str(video)],stdin=subprocess.PIPE)
for f in range(97):
    sheet=Image.new("RGB",(1280,796),"#17232b")
    draw=ImageDraw.Draw(sheet)
    for n,(rig,label) in enumerate((("Einar","埃纳尔"),("Knight","骑士"))):
        for m,on in enumerate((False,True)):
            name=rig+("-on" if on else "-off")
            top=n*398
            with Image.open(root/name/f"{f:03d}.jpg") as frame:sheet.paste(frame,(m*640,top))
            text=f"{label}　{'固定支撑脚' if on else '保留原步态'}"
            if on:text+=f"　{f/24:.2f} 秒"
            draw.text((m*640+15,top+365),text,font=font,fill="white")
    process.stdin.write(sheet.tobytes())
process.stdin.close()
if process.wait():raise RuntimeError("FFmpeg did not finish the complete take")
