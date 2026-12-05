"""以《牵引与抵住》的材质和肩线，在同机位前后 61 个保持帧复查可见表面。"""
import argparse
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

from compare import box_at, inputs, load, overlay


def read(path):
    return json.loads(path.read_text('utf-8-sig'))


def cuff_pixels(a, b):
    # Sobel 边缘或锚点会包含投影。此处按原图褐色靴面分开计数。
    r,g,blue=a.astype(np.int16).transpose(2,0,1)
    boot=(r>g+6)&(r>blue+9)&(r<145)
    changed=np.any(a!=b,axis=2)
    return dict(samples=int(boot.sum()),changed=int(np.count_nonzero(boot&changed)))


def shoulder_line(pic,bounds):
    x,y,xx,yy=bounds
    r,g,b=pic[y-19:yy+13,x:xx].transpose(2,0,1)
    dark=(r<110)&(g<105)&(b<100)
    line=dark.argmax(axis=0).astype(float)
    line[(line==0)|(~dark.any(axis=0))]=np.nan
    return line


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('before',type=Path);p.add_argument('after',type=Path);p.add_argument('report',type=Path)
    p.add_argument('destination',type=Path);args=p.parse_args()
    before,after=inputs(args.before),inputs(args.after);data=read(args.report)
    regions={r['name']:r['boxes'] for r in data['regions']}
    per_frame=[];blobs=[]
    for f in range(21,82):
        a,b=load(before[f]),load(after[f])
        h,w=a.shape[:2]
        box=box_at(regions['Sintel 靴底'],f,w,h)
        x,y,xx,yy=box
        boot=cuff_pixels(a[y:yy,x:xx],b[y:yy,x:xx])
        box=box_at(regions['Einar 伸手侧肩'],f,w,h)
        old,new=shoulder_line(a,box),shoulder_line(b,box)
        delta=new-old;valid=delta[np.isfinite(delta)]
        if valid.size<5:raise RuntimeError(f'第 {f} 帧未取得足够的肩线')
        per_frame.append(dict(frame=f,boot=boot,shoulderColumns=len(valid),
            shoulderDeltaYMedianPx=float(np.median(valid)),shoulderAbsoluteP90Px=float(np.percentile(np.abs(valid),90))))
        if f in (21,42,62,79):
            rects=[box_at(regions[n],f,w,h) for n in ['Sintel 伸手侧肩','Einar 伸手侧肩']]
            x0=min(box[0] for box in rects)-28;x1=max(box[2] for box in rects)+59
            y0=min(box[1] for box in rects)-25;y1=max(box[3] for box in rects)+38
            old,new=a[y0:y1,x0:x1],b[y0:y1,x0:x1]
            blobs.append((f,Image.fromarray(old),Image.fromarray(new),overlay(old,new)))
    summary={}
    for name,rows in data['perFrame'].items():
        chunk=[r for r in rows if 21<=r['frame']<=81]
        worst=max(chunk,key=lambda r:r['above8']/r['pixels'])
        shifts=[r for r in chunk if r['motion']['p90Px'] is not None]
        summary[name]=dict(identical=sum(r['changed']==0 for r in chunk),frames=len(chunk),
            maxFrameP90ShiftPx=max((r['motion']['p90Px'] for r in shifts),default=None),
            worstAbove8Pct=100*worst['above8']/worst['pixels'],worstAbove8Frame=worst['frame'])
    output=dict(summary=summary,bootSamples=sum(r['boot']['samples'] for r in per_frame),
        bootChanged=sum(r['boot']['changed'] for r in per_frame),
        shoulderMinMedianPx=min(r['shoulderDeltaYMedianPx'] for r in per_frame),
        shoulderMaxMedianPx=max(r['shoulderDeltaYMedianPx'] for r in per_frame),
        shoulderMaxAdjacentMedianChangePx=float(np.max(np.abs(np.diff([r['shoulderDeltaYMedianPx'] for r in per_frame])))),
        perFrame=per_frame)
    dest=args.destination;dest.mkdir(exist_ok=True,parents=True)
    (dest/'肩线与靴面.json').write_text(json.dumps(output,ensure_ascii=False,indent=2),'utf-8')
    sheet=Image.new('RGB',(900,4*150),(26,31,34));draw=ImageDraw.Draw(sheet)
    font=ImageFont.truetype('C:/Windows/Fonts/msyh.ttc',16)
    for row,(f,old,new,both) in enumerate(blobs):
        for col,(name,img) in enumerate([('手部权重 0',old),('手部权重 1',new),('红青叠图',both)]):
            scale=min(283/img.width,119/img.height);img=img.resize((round(img.width*scale),round(img.height*scale)),Image.Resampling.NEAREST)
            x=col*300+5;y=row*150;draw.text((x,y+3),f'第 {f} 帧   {name}',font=font,fill='white');sheet.paste(img,(x,y+28))
    sheet.save(dest/'肩与手同帧.png')


if __name__=='__main__':main()
