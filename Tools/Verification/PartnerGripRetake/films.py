"""同步呈现同一表演的两机位原片与复拍。保留导演工程的 82 帧、24 fps。"""
import argparse
import subprocess
from pathlib import Path
import cv2
from PIL import Image,ImageDraw,ImageFont

from check_window import out,tool


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--before', default='原片')
    parser.add_argument('--after', default='复拍')
    parser.add_argument('--output', default='两机位原片与手部复拍-原速.mp4')
    parser.add_argument('--recordings',type=Path,default=out)
    args=parser.parse_args()
    names=[name+'-'+angle for name in (args.before,args.after) for angle in ('原机位','反侧')]
    takes=[cv2.VideoCapture(str(args.recordings/(n+'.mp4'))) for n in names]
    assert all(int(c.get(cv2.CAP_PROP_FRAME_COUNT))==82 and abs(c.get(cv2.CAP_PROP_FPS)-24)<.01 for c in takes)
    w,h=1600,972
    fm=ImageFont.truetype('C:/Windows/Fonts/msyh.ttc',20)
    dest=tool/args.output
    enc=subprocess.Popen(['ffmpeg','-hide_banner','-loglevel','error','-y','-f','rawvideo','-pixel_format','rgb24','-s',f'{w}x{h}',
                          '-framerate','24','-i','-','-c:v','libx264','-preset','fast','-crf','16','-pix_fmt','yuv420p','-movflags','+faststart',str(dest)],stdin=subprocess.PIPE)
    for frame in range(82):
        sheet=Image.new('RGB',(w,h),'#182323');draw=ImageDraw.Draw(sheet)
        for i,(clip,name) in enumerate(zip(takes,names)):
            ok,pixels=clip.read();assert ok
            shot=Image.fromarray(cv2.cvtColor(pixels,cv2.COLOR_BGR2RGB)).resize((800,450),Image.Resampling.LANCZOS)
            x=i%2*800;y=i//2*486
            draw.text((x+10,y+3),name.replace('-','  /  '),font=fm,fill='#eeeae3')
            draw.text((x+635,y+4),f'{frame:02d} / 81     24 fps',font=fm,fill='#b9c9bf')
            sheet.paste(shot,(x,y+35))
        enc.stdin.write(sheet.tobytes())
        if frame==62 and args.before=='原片' and args.after=='复拍':
            sheet.save(tool/'双机位第62帧.jpg',quality=94)
    enc.stdin.close();assert enc.wait()==0
    for clip in takes:clip.release()


if __name__=='__main__':main()
