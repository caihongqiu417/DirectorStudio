"""Review both measured takes at source speed. Keep interval markers distinct from static hits."""
from search import local,load,folder,sys,subprocess
from functools import lru_cache
from PIL import Image, ImageDraw, ImageFont
import numpy as np

@lru_cache
def font(s):
    return ImageFont.truetype('C:/Windows/Fonts/msyh'+('bd' if s>=20 else '')+'.ttc',s)

def skeleton(panel,pose,sign):
    guide=Image.new('RGBA',panel.size)
    draw=ImageDraw.Draw(guide)
    def point(v):
        x,y,z=[v[k] for k in 'xyz']
        return 240+sign*x*155,138-(.9*(y-.77)+sign*.44*(z+.05))/np.hypot(.9,.44)*155
    for joints,color in zip(pose['actors'].values(),[(243,169,111,194),(84,210,193,194)]):
        def path(names,w):
            draw.line([point(joints[k]) for k in names if k in joints],fill=color,width=w,joint='curve')
        path(['Pelvis','Spine','Chest','Neck','Head'],6)
        for side in ['Right','Left']:
            path(['Chest']+[side+k for k in ('Shoulder','UpperArm','Forearm','Hand')],4)
            path(['Pelvis']+[side+k for k in ('Thigh','Shin','Foot','Toes')],5)
        x,y=point(joints['Head'])
        draw.ellipse((x-10,y-13,x+10,y+10),fill=color)
    bg=np.all(np.asarray(panel)<=[30,42,58],axis=-1)
    return Image.composite(Image.alpha_composite(panel.convert('RGBA'),guide).convert('RGB'),panel,Image.fromarray(bg))

def make(views):
    out=folder('film')
    ref=load(views/'data.json')
    passed=local(ref['passed'])
    label=ref['id']
    checked=local(load(passed/(label+'.audit.json'))['check'])
    records=[load(k/(label+'.json')) for k in (checked,passed)]
    assert [r['copy'] for r in records]==[ref['source'],ref['copy']]
    fps=records[0]['fps']
    duration=len(records[0]['rows'])
    old={e['tick'] for e in records[0]['events']}
    names=('before','after')
    poses=[load(views/(name+'.json')) for name in names]
    for reverse,slow,name in [(False,False,'front'),(True,False,'back'),(False,True,'half')]:
        args=['ffmpeg','-loglevel','error','-nostdin','-filter_threads','1','-threads','1','-f','rawvideo',
            '-pix_fmt','rgb24','-s','1024x820','-r',str(fps),'-i','-','-c:v','libx264','-preset','veryfast',
            '-threads','1','-crf','16','-pix_fmt','yuv420p','-movflags','+faststart',str(out/(name+'.mp4'))]
        with subprocess.Popen(args,stdin=subprocess.PIPE,creationflags=subprocess.CREATE_NO_WINDOW) as proc:
            for t in range(duration):
                if slow and not any(tick-3<=t<=tick+4 for tick in old):continue
                pic=Image.new('RGB',(1024,820),'#0a1421')
                draw=ImageDraw.Draw(pic)
                white,dim,green,red='#f1f5fb','#b8cadd','#64e4c6','#ff8882'
                def text(x,y,n,color=white,s=18):
                    draw.text((x,y),n,font=font(s),fill=color,anchor='lt')
                text(20,17,'两帧之间的接触',white,25)
                text(326,21,'反向机位' if reverse else '正向机位',dim)
                text(560,20,('半速  0.5×' if slow else '原速  1×')+f'      {fps} fps',dim)
                text(860,19,f'F {t:02d} / {duration-1}',green,21)
                for i,mode in enumerate(names):
                    x=20+504*i
                    row=records[i]['rows'][t]
                    pose=poses[i][t]
                    text(x,60,'已调整握持与收手' if not i else '追加帧间避让',green if i else white,21)
                    text(x+302,62,'本帧相交  '+str(row['pairs']+row['handPairs'])+' 对',green,17)
                    size=480*276*3
                    with (views/(mode+'.rgb')).open('rb') as f:
                        f.seek((4*t+2*reverse)*size)
                        fixed,near=[Image.frombytes('RGB',(480,276),f.read(size)) for _ in range(2)]
                    pic.paste(skeleton(fixed,pose,-1 if reverse else 1),(x,96))
                    pic.paste(near,(x,382))
                    count=row['nextPairs']+row['nextHandPairs']
                    where='两手' if row['nextHandPairs'] else '手与道具'
                    if t==duration-1:message='末帧'
                    elif count:message=f'F{t} → F{t+1}    {where}可能擦过    {count} 对'
                    else:message=f'F{t} → F{t+1}    未检出相交'
                    text(x,680,message,red if count else green,21)
                    text(x,720,'接方掌垫到握点   %.2f mm'%pose['take'],dim)
                text(20,767,'画面是实采整帧。下方提示按顶点直线移动预测到下一帧的相交，数量为该段不同三角面对数。',dim,16)
                for n in range(duration):
                    x=20+int(n*986/duration)
                    draw.rectangle((x,799,x+15,804),fill=white if n==t else red if n in old else '#458980' if n<t else '#293c51')
                if not slow and t in old:pic.save(out/(name+f'-F{t}.png'))
                proc.stdin.write(pic.tobytes())
                if slow:proc.stdin.write(pic.tobytes())
            proc.stdin.close()
            assert proc.wait()==0

if __name__=='__main__':make(local(sys.argv[1]))
