"""Side-by-side fixed skeletons, matching wrist cameras and measured surface views."""
from fullbody import *
from render import SIZE
from PIL import Image,ImageFont,ImageDraw
W,H=1504,708
FONTS={n:ImageFont.truetype('C:/Windows/Fonts/msyh.ttc',n) for n in (16,18,22)}
WHITE='#ebf2fa'
MUTE='#bdcadb'
GIVE='#ffc086'
TAKE='#73e5cc'
BLUE='#90d2ff'

def bodies(frame,side,center=None):
    pic=Image.new('RGB',(960,552),'#152131')
    d=ImageDraw.Draw(pic)
    close=center is not None
    sign=-1 if side else 1
    def xy(p):
        if close:
            return 480+sign*(p['x']-center['x'])*990,276-sign*(p['z']-center['z'])*990
        return 480+sign*p['x']*281,505-281*(p['y']+sign*.08*p['z'])
    if close:
        for i in range(30,960,99):d.line((i,0,i,552),fill='#1e2e42',width=2)
        for i in range(24,552,99):d.line((0,i,960,i),fill='#1e2e42',width=2)
    else:
        d.line((0,505,960,505),fill='#40516a',width=2)
    for j,actor in enumerate(frame['actors']):
        if close and j==0:continue
        p={v['name']:xy(v['position']) for v in actor['joints']}
        c=[GIVE,TAKE][j]
        def chain(keys,width,col=c):
            pts=[p[k] for k in keys if k in p]
            if len(pts)<2:return
            d.line(pts,fill=col,width=width,joint='curve')
            for x,y in pts:
                r=width*.7
                d.ellipse((x-r,y-r,x+r,y+r),fill=col)
        if not close:
            chain(['Pelvis','Spine','Chest','Neck','Head'],10)
            x,y=p['Head']
            d.ellipse((x-22,y-35,x+22,y+18),outline=c,width=6)
        for limb in ('Left','Right'):
            if close and limb!='Left':continue
            arm=[limb+part for part in ('Shoulder','UpperArm','Forearm','Hand')]
            chain(([] if close else ['Chest'])+arm,13 if close else 7)
            if not close:chain(['Pelvis']+[limb+part for part in ('Thigh','Shin','Foot','Toes')],9)
            for digit in ('Thumb','Index','Middle','Ring','Little'):
                chain([limb+'Hand']+[limb+digit+str(i) for i in (1,2,3)],5 if close else 2)
            if close:
                chain([limb+'Hand',limb+'Middle1'],9,WHITE)
                x,y=p[limb+'Hand']
                d.ellipse((x-16,y-16,x+16,y+16),outline=WHITE,width=4)
    return pic.resize((480,276),Image.Resampling.LANCZOS)

def load(job,world,k):
    audit=read(local(read(job/'report.json')['audit'])/(k+'.json'))
    meshes=[job/(k+'.'+s+'.rgb') for s in ('before','after')]
    rigs=[body(path,k)[1] for path in (EARLIER,world)]
    assert audit['clear'] and audit['fps']==24 and all(len(r)==audit['frames'] for r in rigs)
    return k,audit,rigs,meshes

def view(clip,t,s):
    k,record,rigs,meshes=clip
    r=record['rows'][t]
    idx=record['receiverIndex']
    pic=Image.new('RGB',(W,H),'#0c141f')
    d=ImageDraw.Draw(pic)
    def text(x,y,label,col=WHITE,n=18):
        d.text((x,y),label,fill=col,font=FONTS[n],anchor='lm')
    text(20,23,['罗盘','青釉杯'][int(k)]+'    /    '+['正面','背面'][s]+'    /    固定全身',WHITE,22)
    text(530,23,'接收手俯视    /    白线指向中指根',MUTE)
    text(1024,23,'接收手实采网格    /    原速 24 fps',MUTE)
    text(1412,23,f'F{t:02}',BLUE,22)
    points={p['name']:p['position'] for p in rigs[0][t]['actors'][1]['joints']}
    center={k:(points['LeftUpperArm'][k]+points['LeftHand'][k])*.5 for k in 'xyz'}
    for j,name in enumerate(['before','after']):
        y=48+j*320
        state=rigs[j][t]
        pic.paste(bodies(state,s),(16,y))
        pic.paste(bodies(state,s,center),(512,y))
        with meshes[j].open('rb') as f:
            f.seek((2*t+s)*SIZE)
            pic.paste(Image.frombytes('RGB',(480,276),f.read(SIZE)),(1008,y))
        text(31,y+21,'换角原版' if not j else '退手三键',WHITE if not j else BLUE)
        a=r[name][idx]
        text(20,y+296,'肘移 %.1f mm      腕移 %.1f mm'%(a['elbowStepMm'],a['wristStepMm']),MUTE,16)
        text(529,y+296,'腕弯 %.1f°     世界腕转 %.1f°     相对腕转 %.1f°'%(a['bend'],a['world'],a['relative']),WHITE if not j else TAKE,16)
        text(1024,y+296,'掌垫距物 %.2f mm     最近手面距物 %.2f mm'%(a['padMm'],a['skinMm']),MUTE,16)
    text(19,689,'● 递出者',GIVE,16)
    text(133,689,'● 接收者',TAKE,16)
    text(249,689,'另一腕偏移 %.2f mm'%r['otherWristShiftMm'],MUTE,16)
    a=r['ordinary'][idx]
    text(529,689,'普通版参照    %.1f°  /  %.1f°  /  %.1f°'%(a['bend'],a['world'],a['relative']),MUTE,16)
    text(1024,689,'画面由实采骨骼和手部表面重绘。',MUTE,16)
    return pic

def record(job,world):
    out=fresh('film')
    clips=[load(job,world,k) for k in REFERENCE]
    info=[]
    for side,name in enumerate(['front','back']):
        dst=out/(name+'.mp4')
        args=['ffmpeg','-loglevel','error','-nostdin','-n','-filter_threads','1','-threads','1','-f','rawvideo',
            '-pix_fmt','rgb24','-s',f'{W}x{H}','-r','24','-i','-','-an','-c:v','libx264','-preset','veryfast',
            '-threads','1','-crf','16','-pix_fmt','yuv420p','-movflags','+faststart',dst]
        with subprocess.Popen(args,stdin=subprocess.PIPE,cwd=out,creationflags=subprocess.CREATE_NO_WINDOW|
                subprocess.BELOW_NORMAL_PRIORITY_CLASS) as proc:
            for clip in clips:
                for t in range(clip[1]['frames']):
                    image=view(clip,t,side)
                    if t in clip[1]['subset']:image.save(out/f'{name}-{clip[0]}-{t}.png')
                    proc.stdin.write(image.tobytes())
            proc.stdin.close()
            assert not proc.wait()
        stream=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_streams','-of','json',dst]))['streams'][0]
        assert stream['avg_frame_rate']=='24/1' and int(stream['nb_frames'])==sum(c[1]['frames'] for c in clips)
        info.append(dict(name=name,fps=24,frames=int(stream['nb_frames']),sha=sha(dst)))
    write(out/'report.json',dict(views=job.name,world=world.name,films=info))
if __name__=='__main__':record(local(sys.argv[1]),local(sys.argv[2]))
