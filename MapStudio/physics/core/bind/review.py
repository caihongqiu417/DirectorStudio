"""Compare saved joint and proxy positions at the take frame rate, CPU only."""
import json
from pathlib import Path
import subprocess
import sys
from PIL import Image, ImageDraw, ImageFont

root=Path(sys.argv[1])
read=lambda name:json.loads((root/name).read_text(encoding='utf8'))
report=read('report.json')
fps=report['clip']['fps']
count=report['clip']['length']
cx,ground,cz=report['ground']['point']
tracks=[read(key+'.frames.json') for key in ('empty','dock','moved')]
font=lambda n:ImageFont.truetype('C:/Windows/Fonts/msyh.ttc',n)
big,small,mono=font(23),font(17),font(15)
ink='#f3f5fa'
muted='#b9cbdc'
side=['Left','Right']
tint=['#f5c35e','#5adcda']
chains=[['Pelvis','Spine','Chest','Neck','Head']]
for s in side:
    chains.extend([['Pelvis',s+'Thigh',s+'Shin',s+'Foot',s+'Toes'],['Chest',s+'UpperArm',s+'Forearm',s+'Hand']])

def render(t):
    im=Image.new('RGB',(1350,810),'#0f1b2b')
    d=ImageDraw.Draw(im)
    d.text((24,12),'同一段步行  /  侧面关节与俯视位置',fill=ink,font=big)
    d.text((1015,18),f'作品帧 {t:02d}    源帧 {tracks[0][t]["sourceFrame"]}    {fps} fps',fill=muted,font=small)
    for i,tr in enumerate(tracks):
        r=tr[t]
        j=r['joints']
        X,Y,Z=(cx,ground,cz) if i else (0,0,0)
        A=450*i+225
        d.rounded_rectangle((A-214,60,A+214,770),12,fill='#18283a')
        d.text((A-194,73),['空工程  /  草地与土壤','浅滩  /  原走位','沿 Z 移开 3 米  /  区域外'][i],font=big,fill=ink)
        xy=lambda p:(round(A+145*(p[0]-X)),round(385-145*(p[1]-Y)))
        xz=lambda p:(round(A+43*(p[0]-X)),round(620+43*(p[2]-Z)))
        def dot(p,c,r=4):
            a,b=p
            d.ellipse((a-r,b-r,a+r,b+r),fill=c)
        d.line((A-193,385,A+193,385),fill=muted,width=2)
        if i==1:d.rectangle((A-193,round(385+145*ground),A+193,384),fill='#2371a0')
        for n,chain in enumerate(chains):
            c=tint[(n-1)//2] if n else ink
            d.line([xy(j[k]) for k in chain],fill=c,width=5)
            for k in chain:dot(xy(j[k]),c,10 if k=='Head' else 4)
        d.rectangle((A-86,534,A+86,706),fill='#1b516a' if i else '#285449',outline=muted)
        d.text((A-192,449),'俯视',font=small,fill=muted)
        for k,s in enumerate(side):
            foot=s+'Foot'
            points=[xz(f['joints'][foot]) for f in tr[:t+1]]
            if len(points)>1:d.line(points,fill=tint[k],width=2)
            dot(points[-1],tint[k])
            d.text((A-191+105*k,404),['左脚','右脚'][k],font=small,fill=tint[k])
        if i:
            b=r['body']
            x,y=xy(b['position'])
            # Only a centre mark in side view. The box is farther along Z
            # than both legs. Project its rotated footprint in the plan.
            a,h,c,w=b['rotation']
            u,v=b['size'][0]/2,b['size'][2]/2
            bx,by,bz=b['position']
            corners=[xz((bx+(1-2*h*h-2*c*c)*du+2*(a*c+h*w)*dv,by,
                         bz+2*(a*c-h*w)*du+(1-2*a*a-2*h*h)*dv))
                     for du,dv in ((-u,-v),(u,-v),(u,v),(-u,v))]
            d.polygon(corners,outline='#ed9e74',width=2)
            d.text((A+62,404),'箱体中心',font=small,fill='#ed9e74')
            dot((x,y),'#ed9e74')
        e=r['environment']
        labels={'water':'波峰','grass':'草弯','soil':'压痕'}
        line='   '.join(f"{labels[s['kind']]} {s['peak']*1000:.1f} mm" for s in e['surfaces'])
        d.text((A-192,725),line,font=small,fill=ink)
        d.text((A+98,548),'4 米区域',font=mono,fill=muted)
        if i:
            touching={a.get('joint') or '箱' for a in e['contacts']}
            names=[label for key,label in [('LeftFoot','左脚'),('RightFoot','右脚'),('箱','箱')] if key in touching]
            d.text((A+98,580),'触水',font=mono,fill=muted)
            d.text((A+98,604),' '.join(names) or '无',font=mono,fill=ink)
    d.text((25,779),'侧视仅示关节与箱心标记。俯视矩形为试算区域，框外未求解水面。',fill=muted,font=small)
    return im

cmd=['ffmpeg','-nostdin','-loglevel','error','-n','-f','rawvideo','-pix_fmt','rgb24','-s','1350x810',
    '-framerate',str(fps),'-i','-','-an','-c:v','libx264','-threads','1','-preset','veryfast','-crf','16',
    '-pix_fmt','yuv420p','-movflags','+faststart',str(root/'walk.mp4')]
with subprocess.Popen(cmd,stdin=subprocess.PIPE) as enc:
    for tick in range(count):
        frame=render(tick)
        if tick in (0,7,20,46):frame.save(root/f'f{tick:03d}.png')
        enc.stdin.write(frame.tobytes())
    enc.stdin.close()
    if enc.wait():raise RuntimeError('编码失败')
