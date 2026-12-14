"""Compare the actual saved package at identical camera coordinates and frame times."""
from compact import *
from PIL import Image,ImageDraw,ImageFont
import struct
REF=ROOT/'combined/film-zrhu1r95'
BASE=ROOT/'combined/before-t3g6pvkq'
RASTER=ROOT/'gripcheck/views-3zxu75yd/Raster.dll'
FONT={n:ImageFont.truetype('C:/Windows/Fonts/msyh.ttc',n) for n in (16,18,22)}
WHITE='#e5f1ff'
BLUE='#88dcff'
MUTED='#aabbd1'
W,H=1504,704
SIZE=480*276*3

def render(k,audit,out):
    info=read(audit/(k+'.json'))
    mesh=local(info['mesh'])
    rec=read(mesh/'run.json')['sources'][k]
    assert info['copy']==rec['copy']==digest(mesh/(k+'.directorpack'))
    assert info['source']==digest(BASE/(k+'.directorpack'))
    assert digest(mesh/(k+'.states.json'))==rec['states']
    states=[read(p/(k+'.states.json'))['states'] for p in (BASE,mesh)]
    before=REF/(k+'.before.rgb')
    anchor=REF/(k+'.anchor')
    assert anchor.read_bytes()==b''.join(struct.pack('<fff',*[s['row']['hands'][0]['palm'][v] for v in 'xyz']) for s in states[0])
    result=out/(k+'.rgb')
    temp=out/(k+'.tmp')
    with open_stream(mesh/(k+'.bin')) as f,temp.open('xb') as tmp:shutil.copyfileobj(f,tmp,1024*1024)
    if digest(temp)!=rec['vertices']:raise ValueError('Wrong capture')
    try:
        subprocess.run(['dotnet',RASTER,anchor,temp,result,mesh/(k+'.digits.bin')],check=True,cwd=out)
    finally:
        if temp.parent==out and out.parent==AREA:temp.unlink()
    assert before.stat().st_size==result.stat().st_size==len(states[0])*SIZE*4
    print(k,info['clear'],flush=True)
    return k,info,states,[before,result]

def arms(s):
    pic=Image.new('RGB',(960,552),'#152131')
    draw=ImageDraw.Draw(pic)
    at=lambda p:(525+510*p['x'],310-510*p['z'])
    for j in [1,2,0,3]:
        h=s['row']['hands'][j]
        pts=[at(s['shoulders'][j]),at(s['elbows'][j]),at(h['wrist']),at(h['palm'])]
        c='#ffb576' if j<2 else '#61e4c3'
        draw.line(pts,fill=c,width=11 if j in (0,3) else 6,joint='curve')
        for n,(x,y) in enumerate(pts):
            r=(12,14,11,7)[n]
            draw.ellipse((x-r,y-r,x+r,y+r),fill=c if n!=1 else '#162435',outline=c,width=5)
    return pic.resize((480,276),Image.Resampling.LANCZOS)

def view(clip,t,reverse):
    k,info,states,files=clip
    row=info['rows'][t]
    pic=Image.new('RGB',(W,H),'#0c141f')
    draw=ImageDraw.Draw(pic)
    def label(x,y,text,col=WHITE,size=18):draw.text((x,y),text,font=FONT[size],fill=col,anchor='lm')
    label(18,24,['罗盘','青釉杯'][int(k)]+'    /    '+['正面','反面'][reverse]+'    /    肩肘腕俯视',WHITE,22)
    label(532,24,'实采四手和道具    /    固定机位',MUTED)
    label(1026,24,'同路径跟拍    /    原速 24 fps',MUTED)
    label(1418,24,f'F{t:02}',BLUE,22)
    for j,channel in enumerate(['before','after']):
        y=48+j*320
        pic.paste(arms(states[j][t]),(16,y))
        with files[j].open('rb') as f:
            f.seek((4*t+2*reverse)*SIZE)
            for i in range(2):pic.paste(Image.frombytes('RGB',(480,276),f.read(SIZE)),(512+496*i,y))
        label(31,y+20,'原工程' if not j else '改展示朝向 · 原生副本',WHITE if not j else BLUE)
        u,v=row[channel][0],row[channel][3]
        label(24,y+297,'递出腕弯 %.1f°   腕转 %.1f°   肘移 %.1f mm'%(u['bend'],u['relative'],u['elbowStepMm']),'#ffbe91',16)
        label(528,y+297,'接收腕弯 %.1f°   腕转 %.1f°   肘移 %.1f mm'%(v['bend'],v['relative'],v['elbowStepMm']),'#8be4cb',16)
        label(1024,y+297,'手物最小间隙    递出 %.2f mm    接收 %.2f mm'%(u['skinMm'],v['skinMm']),WHITE,16)
    clearance='本段四手和道具扫掠通过' if info['clear'] else '出现相交，不能采用'
    label(24,688,clearance,BLUE if info['clear'] else '#ff8076',16)
    label(528,688,'当前道具位置差 %.2f mm   朝向差 %.2f°'%(row['shift'],row['turn']),MUTED,16)
    label(1024,688,'腕转按相对前臂计算。三角面来自整帧实际蒙皮。',MUTED,16)
    return pic

def record(audits):
    out=fresh('film')
    clips=[render(str(k),audit,out) for k,audit in enumerate(audits)]
    report={}
    for i,name in enumerate(('front','back')):
        dest=out/(name+'.mp4')
        args=['ffmpeg','-loglevel','error','-nostdin','-n','-filter_threads','1','-threads','1','-f','rawvideo',
            '-pix_fmt','rgb24','-s',f'{W}x{H}','-r','24','-i','-','-an','-c:v','libx264','-preset','veryfast',
            '-threads','1','-crf','16','-pix_fmt','yuv420p','-movflags','+faststart',dest]
        with subprocess.Popen(args,cwd=out,stdin=subprocess.PIPE) as proc:
            for clip in clips:
                k,info=clip[:2]
                assert info['fps']==24
                for t in range(len(info['rows'])):
                    img=view(clip,t,i)
                    if t in [info['exchange'],info['firstFree']]:img.save(out/f'{k}-{name}-{t}.png')
                    proc.stdin.write(img.tobytes())
            proc.stdin.close()
            assert proc.wait()==0
        stream=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_streams','-of','json',dest]))['streams'][0]
        assert stream['avg_frame_rate']=='24/1' and int(stream['nb_frames'])==sum(len(c[1]['rows']) for c in clips)
        report[name]=dict(fps=24,count=int(stream['nb_frames']),sha=digest(dest))
    write(out/'report.json',dict(views=report,audits=[p.name for p in audits],raster=digest(RASTER)))
if __name__=='__main__':record([local(p) for p in sys.argv[1:]])
