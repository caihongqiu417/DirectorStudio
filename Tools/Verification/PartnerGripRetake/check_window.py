"""用发行工作台的时间尺与接触面板复查两演员；所有输入均指向本次运行的窗口。"""
import argparse
import json
import os
from pathlib import Path
import shutil
import sys
import time

from PIL import Image
import win32api, win32con, win32gui

tool=Path(__file__).resolve().parent
root=tool.parents[2]
out=root/'Evidence/PartnerGripRetake'
out.mkdir(parents=True,exist_ok=True)
sys.path.insert(0,str(tool.parent/'DialogueScript'))
from verify_player import start, close, click

source=root/'Assets/StreamingAssets/Examples/MotionPartnerRehearsal.director'
film=root/'Build/Windows/DirectorStudio.exe'

def make(label,weight,shift=0,giving=0,side='Right',other='Right',x=0,z=0):
    p=json.loads(source.read_text('utf8'))
    a,b=p['actors']
    # 可选的走位调整保留每个源键的轨迹形状，两个演员沿彼此初始站位的水平连线靠拢。
    import math
    dx=a['path'][0]['position']['x']-b['path'][0]['position']['x'];dz=a['path'][0]['position']['z']-b['path'][0]['position']['z']
    distance=math.hypot(dx,dz)
    for k in b['path']:
        k['position']['x']+=dx/distance*shift+x;k['position']['z']+=dz/distance*shift+z
    for m in p['importedMotions']:
        file=m['asset'][4:]+'.bvh'; target=out/'Motions'/file;target.parent.mkdir(exist_ok=True)
        if not target.is_file():shutil.copyfile(source.parent/'Motions'/file,target)
    giver,taker=p['actors'][giving],p['actors'][1-giving]
    p['contacts']=[dict(id='contact-hand', actor=giver['id'],target=taker['id'],actorTarget=True,hand=side,targetHand=other,
                        start=7,fadeIn=6,hold=69,fadeOut=0,weight=weight)]
    p['title']=label
    file=out/(label+'.director');file.write_text(json.dumps(p,ensure_ascii=False,indent=2),'utf8');return file

def capture(win,path):
    path.parent.mkdir(parents=True,exist_ok=True);win.capture(path)

def seek(win,f):
    click(win,int(292+700*(f+.5)/82),653)

def shot(win,name):capture(win,out/(name+'.png'))

def main():
    ap=argparse.ArgumentParser();ap.add_argument('name');ap.add_argument('--weight',type=float,default=1);ap.add_argument('--shift',type=float,default=0)
    ap.add_argument('--giving',type=int,default=0);ap.add_argument('--side',default='Right');ap.add_argument('--other',default='Right');ap.add_argument('--film',action='store_true');ap.add_argument('--x',type=float,default=0);ap.add_argument('--z',type=float,default=0)
    ap.add_argument('--frames',nargs='+',type=int,default=[18,30,45,60,74,81]);ap.add_argument('--all',action='store_true');ap.add_argument('--open',type=Path)
    args=ap.parse_args();file=args.open or make(args.name,args.weight,args.shift,args.giving,args.side,args.other,args.x,args.z)
    folder=out/args.name;folder.mkdir(exist_ok=True)
    run,win=start(film,file,folder/'窗口.log')
    try:
        (folder/'pid.txt').write_text(str(run.pid))
        if not args.film:
            click(win,95,398 if args.giving==0 else 430);click(win,1221,165);time.sleep(.4)
            capture(win,folder/'面板初始.png')
            click(win,1115,315);time.sleep(.35)
            capture(win,folder/'选中约束.png')
            # 点击属性栏滚动轨道底端，使面板显示掌心误差。
            click(win,1262,779);time.sleep(.3)
        for f in (range(82) if args.all else args.frames):
            seek(win,f);time.sleep(.10)
            capture(win,folder/('帧%03d.png'%f))
    finally:close(run,win)

if __name__=='__main__':main()
