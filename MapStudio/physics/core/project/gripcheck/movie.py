"""Full take, reverse camera, and a separate slow-motion window."""
from sample import load,local,create,sys
from functools import lru_cache
import subprocess
import numpy as np
from PIL import Image,ImageDraw,ImageFont

@lru_cache
def font(size):
    return ImageFont.truetype('C:/Windows/Fonts/msyh'+('bd' if size>=20 else '')+'.ttc',size)

def arms(panel,pose,sign):
    # Only the shared body and limb chain are used. Finger meshes are separate
    # Player readbacks, including the active SDK offsets.
    guide=Image.new('RGBA',panel.size)
    draw=ImageDraw.Draw(guide)
    def project(p):
        x,y,z=(p[k] for k in 'xyz')
        return 240+sign*x*155,138-(.90*(y-.77)+sign*.44*(z+.05))/np.hypot(.44,.90)*155
    for joints,color in zip(pose.values(),((246,176,124,209),(77,210,194,205))):
        def path(names,w):
            draw.line([project(joints[k]) for k in names if k in joints],fill=color,width=w,joint='curve')
        path(['Pelvis','Spine','Chest','Neck','Head'],6)
        for side in ('Right','Left'):
            path(['Chest']+[side+k for k in ('Shoulder','UpperArm','Forearm','Hand')],4)
            path(['Pelvis']+[side+k for k in ('Thigh','Shin','Foot','Toes')],5)
        x,y=project(joints['Head'])
        draw.ellipse((x-10,y-13,x+10,y+10),fill=color)
    bg=np.all(np.asarray(panel)<=[30,42,58],axis=-1)
    return Image.composite(Image.alpha_composite(panel.convert('RGBA'),guide).convert('RGB'),panel,Image.fromarray(bg))

def render(views,out,back,slow):
    reports=local(load(views/'input.json')['report'])
    for i,title in enumerate(['罗盘','青釉杯']):
        items=[load(reports/f'{i}.{mode}.json') for mode in ('source','sdk')]
        pose=load(views/f'{i}.joints.json')
        release=items[0]['release']
        duration=len(pose)
        for t in range(duration):
            if slow and not release-4<=t<=release+8:continue
            pic=Image.new('RGB',(1024,852),'#0a1421')
            draw=ImageDraw.Draw(pic)
            white,dim,green,red='#edf4fa','#b2cadd','#69dec1','#ff817e'
            def text(x,y,label,color=white,size=18):
                draw.text((x,y),label,fill=color,font=font(size),anchor='lt')
            text(20,16,title+'   /   松手复核',white,25)
            text(322,21,'反向机位' if back else '正向机位',dim)
            text(512,21,('半速  0.5×' if slow else '原速  1×')+'     24 fps',dim)
            text(814,18,f'F {t:02d} / {duration-1}',green,21)
            for col,mode in enumerate(['source','sdk']):
                x=20+504*col
                item=items[col]
                hand=item['rows'][t]['hands'][item['giving']]
                text(x,59,'原动作' if not col else '逐步松指 · SDK 实采',white if not col else green,21)
                text(x+320,61,'手持' if t<release else ('松手' if t==release else '已离手'),dim)
                size=480*276*3
                with (views/f'{i}.{mode}.rgb').open('rb') as f:
                    f.seek((4*t+2*back)*size)
                    full,detail=[Image.frombytes('RGB',(480,276),f.read(size)) for _ in range(2)]
                pic.paste(arms(full,pose[t],-1 if back else 1),(x,94))
                pic.paste(detail,(x,379))
                text(x,669,'指面最大位移',dim)
                text(x+146,666,f"{hand['fingerStepMm']:.2f} mm",green if col else white,22)
                text(x+316,669,f"腕转 {hand['wristStepDeg']:.1f}°",dim)
                text(x,701,f"掌垫距物体 {hand['padMm']:.2f} mm",dim,17)
                text(x+240,701,f"最近手面 {hand['skinMm']:.2f} mm",dim,17)
                for n in range(release-4,release+9):
                    left=x+34*(n-release+4)
                    magnitude=item['rows'][n]['hands'][item['giving']]['fingerStepMm']
                    color=green if col else red
                    draw.rectangle((left,780-min(51,magnitude*.62),left+27,780),fill=color if t>=n else '#314358')
                    if t==n:draw.rectangle((left,785,left+27,787),fill=white)
            text(20,807,'递出手指骨分区',dim,16)
            for j,(digit,color) in enumerate(zip('拇食中环小',('#f0677f','#f4c547','#67dcb0','#64adf0','#b68ef3'))):
                x=163+j*59
                draw.rectangle((x,809,x+12,822),fill=color)
                text(x+18,807,digit,white,16)
            text(493,807,f'柱高为 F{release-4}–{release+8} 逐帧位移，近景跟随递出手。',dim,16)
            if not slow and t in [release-1,release,release+2]:
                pic.save(out/f'{i}-view{int(back)}-F{t}.png')
            yield pic
            if slow:yield pic

if __name__=='__main__':
    views=local(sys.argv[1])
    out=create('film')
    for name,back,slow in [('front',False,False),('back',True,False),('half',False,True)]:
        args=['ffmpeg','-loglevel','error','-nostdin','-filter_threads','1','-threads','1','-f','rawvideo',
              '-pix_fmt','rgb24','-s','1024x852','-r','24','-i','-','-c:v','libx264','-preset','veryfast',
              '-threads','1','-crf','16','-pix_fmt','yuv420p','-movflags','+faststart',str(out/(name+'.mp4'))]
        with subprocess.Popen(args,stdin=subprocess.PIPE,creationflags=subprocess.CREATE_NO_WINDOW) as child:
            for frame in render(views,out,back,slow):child.stdin.write(frame.tobytes())
            child.stdin.close()
            assert child.wait()==0
