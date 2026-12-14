"""从已核实的整帧骨点制作原速诊断片，全程不加载引擎或替换工程。"""
import hashlib
import json
from functools import lru_cache
from pathlib import Path
import subprocess
import sys
from PIL import Image, ImageDraw, ImageFont

W,H=1440,816
BG='#0e1722'
BOARD='#172637'
GRID='#26394e'
WHITE='#edf4ff'
MUTED='#a9bcd3'
OLD='#7acfff'
BASE='#ffb15f'
NEW='#79efc8'
keys=['ordinary','reference','edited']

@lru_cache(None)
def font(size,bold):
    return ImageFont.truetype('C:/Windows/Fonts/msyh'+('bd' if bold else '')+'.ttc',size)

def draw_frame(n,report,data,rows,t,reverse):
    image=Image.new('RGB',(W,H),BG)
    d=ImageDraw.Draw(image)
    row=rows[t]
    def text(x,y,v,c=WHITE,size=19,bold=False):
        d.text((x,y),v,font=font(size,bold),fill=c)
    def circle(pt,r,c,fill=True):
        x,y=pt
        d.ellipse((x-r,y-r,x+r,y+r),fill=c if fill else None,outline=c,width=2)
    def panel(x,y,w,h):
        d.rounded_rectangle((x,y,x+w,y+h),14,fill=BOARD)
    def floor(x0,y0,width,h):
        for i in range(1,8):
            x=x0+width*i/8
            d.line((x,y0,x,y0+h),GRID)
        for j in range(1,5):
            y=y0+h*j/5
            d.line((x0,y,x0+width,y),GRID)
    def rig(points,project,c):
        for chain in [['Pelvis','Spine','Chest','Neck','Head']]+[
            [root]+[side+k for k in limb] for side in ['Left','Right']
            for root,limb in [('Chest',['Shoulder','UpperArm','Forearm','Hand']),
                              ('Pelvis',['Thigh','Shin','Foot','Toes'])]]:
            pts=[project(points[k]) for k in chain if k in points]
            d.line(pts,c,width=5,joint='curve')
            for pt in pts:
                circle(pt,3,c)
        circle(project(points['Head']),12,c,False)
    facing=-1 if reverse else 1
    title=['罗盘','青釉杯'][n]
    text(22,13,title+'   /   交接落空，退手时的右掌和双脚',WHITE,26,True)
    text(940,19,('反面' if reverse else '正面')+'     固定全身机位     24 帧 / 秒',MUTED,18)
    text(1295,12,f'F{t:02d} / 51',NEW,26,True)
    for i,(key,c,label) in enumerate(zip(keys,[MUTED,OLD,BASE],['普通版','换角版   ·   保持原轨的参照','三键版   ·   允许跟随'])):
        x=20+470*i
        panel(x,62,460,350)
        text(x+18,76,label,c,20,True)
        floor(x+10,115,440,275)
        def proj(p):
            return (x+230+facing*173*(.91*p[0]-.415*p[2]),390-173*p[1])
        f=data[key][t]
        rig(f['partner'],proj,'#667990')
        rig(f['actor'],proj,c)
        for p in [f['palm'],f['actor']['LeftFoot'],f['actor']['RightFoot']]:
            circle(proj(p),6,WHITE,False)
    text(24,427,'下方叠看两项独立骨架预览',WHITE,18,True)
    text(342,427,'●  换角版轨迹',OLD,17)
    text(525,427,'●  三键版原位',BASE,17)
    text(701,427,'●  求解后',NEW,17)
    text(908,427,'掌心和脚踝为实采骨点，未测扶物与鞋底压力',MUTED,17)
    for i,(key,label,initial,final) in enumerate([
        ('hand','保持右掌原轨   ·   俯视','palmMm','solvedPalmMm'),
        ('foot','保持落定的左脚   ·   俯视','frontMm','solvedFrontMm')]):
        x=20+705*i
        panel(x,464,695,290)
        text(x+18,477,label,WHITE,20,True)
        text(x+380,480,'相对换角版的距离',MUTED,17)
        def pos(k,j):
            f=data[k][j]
            u,_,v=f['palm'] if i==0 else f['actor']['LeftFoot']
            cx,cz=(-.52,.478) if i==0 else (-.396,.055)
            return (x+180+facing*1120*(u-cx),628-facing*1120*(v-cz))
        floor(x+14,514,322,224)
        for k,c,r in [('reference',OLD,9),('edited',BASE,7),(key,NEW,4)]:
            coords=[pos(k,j) for j in range(max(0,t-4),t+1)]
            if k=='reference':
                d.line([pos(k,j) for j in range(len(rows))],OLD,1)
            if len(coords)>1:
                d.line(coords,c,2)
            circle(coords[-1],r,c,k!='reference')
        text(x+380,521,f'{row[initial]:.2f}',BASE,26,True)
        text(x+477,524,'→',MUTED,21)
        text(x+529,521,f'{row[final]:.2f} mm',NEW,24,True)
        x0=x+378
        chart=lambda j,v:(x0+5.4*j,684-v*6.5)
        d.line((x0,684,x0+276,684),GRID,2)
        for k,c in [(initial,BASE),(final,NEW)]:
            d.line([chart(j,q[k]) for j,q in enumerate(rows)],c,width=2)
        d.line((x0+5.4*t,572,x0+5.4*t,689),WHITE)
        state='沿原表演移动' if i==0 else ('落定区间' if row['hold'] else '自由或过渡')
        text(x+379,702,state+'    /    F0 至 F51',MUTED,16)
    text(23,772,'右脚在退手区间持续站定，两版同帧位置差小于 0.001 毫米。绿色只表示骨架解算，未经播放器重新蒙皮。',MUTED,17)
    return image

def film(out,reverse):
    name='back' if reverse else 'front'
    target=out/(name+'.mp4')
    command=['ffmpeg','-nostdin','-hide_banner','-loglevel','error','-n','-threads','1',
             '-filter_threads','1','-f','rawvideo','-pix_fmt','rgb24','-s',f'{W}x{H}',
             '-r','24','-i','-','-an','-c:v','libx264','-threads','1','-preset','veryfast',
             '-crf','17','-pix_fmt','yuv420p','-movflags','+faststart',str(target)]
    if target.exists():
        raise FileExistsError(target)
    with subprocess.Popen(command,stdin=subprocess.PIPE) as writer:
        for n in range(2):
            report=json.loads((out/f'{n}.report.json').read_bytes())
            def fetch(k):
                raw=(out/f'{n}.{k}.json').read_bytes()
                if hashlib.sha256(raw).hexdigest()!=report['files'][k]:
                    raise ValueError(k)
                return json.loads(raw)
            points,rows=fetch('points'),fetch('rows')
            if report['fps']!=24 or len(rows)!=52:
                raise ValueError('需按原始帧率与长度重设放映参数')
            for t in range(len(rows)):
                image=draw_frame(n,report,points,rows,t,reverse)
                if t==28:
                    image.save(out/f'{n}-{name}.png')
                writer.stdin.write(image.tobytes())
    if writer.returncode:
        raise RuntimeError(writer.returncode)
    print(target)

if __name__=='__main__':
    for rear in [False,True]:
        film(Path(sys.argv[1]),rear)
