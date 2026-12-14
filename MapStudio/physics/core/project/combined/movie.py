"""Paired 24 fps views of native arm positions and measured skinned triangles, no animation synthesis."""
from player import BASE, local, fresh, digest, read, write
import sys, struct, subprocess, json
from PIL import Image, ImageDraw, ImageFont

RASTER = BASE / 'gripcheck/views-3zxu75yd/Raster.dll'
W,H=1504,708
SIZE=480*276*3
WHITE='#edf4ff'
MUTE='#b8c8de'
GIVE='#ffb576'
TAKE='#64dec4'
LAYER='#8ce8ff'
FONT={px:ImageFont.truetype('C:/Windows/Fonts/msyh.ttc',px) for px in (16,18,21,23)}

def prepare(out,audit,run,spec):
    k=str(spec['i'])
    record=read(audit/(k+'.json'))
    scenes={}
    for label in ['before','both']:
        root=local(run[label])
        metadata=next(v for v in read(root/'run.json')['inputs'] if v['id']==k)
        assert metadata['copy']==record['copy']
        states=root/(k+'.states.json')
        assert digest(states)==metadata['states']
        assert digest(root/(k+'.bin'))==metadata['vertices']
        data=read(states)['states']
        assert all(s['row']['hands'][0]['actor']==s['row']['owner'] for s in data if s['row']['owner'])
        anchor=out/(k+'.anchor')
        if label=='before':
            with anchor.open('xb') as f:
                for state in data:
                    f.write(struct.pack('<fff',*[state['row']['hands'][0]['palm'][a] for a in 'xyz']))
        output=out/(k+'.'+label+'.rgb')
        subprocess.run(['dotnet',RASTER,anchor,root/(k+'.bin'),output,root/(k+'.digits.bin')],cwd=out,check=True)
        assert output.stat().st_size==len(data)*4*SIZE
        scenes[label]=(data,output)
        print(k,label,'rasterized',flush=True)
    return record,scenes

def links(state):
    # Both rows share fixed world XZ axes. The top view includes wrists and
    # palms, not simulated digits or reconstructed full bodies.
    result=Image.new('RGB',(960,552),'#152131')
    d=ImageDraw.Draw(result)
    for x in range(27,960,102):d.line((x,0,x,552),fill='#1e2a3a',width=2)
    for y in range(0,552,102):d.line((0,y,960,y),fill='#1e2a3a',width=2)
    def at(p):return (525+510*p['x'],310-510*p['z'])
    for j in [1,2,3,0]:
        color=GIVE if j<2 else TAKE
        hand=state['row']['hands'][j]
        chain=[at(state['shoulders'][j]),at(state['elbows'][j]),at(hand['wrist']),at(hand['palm'])]
        d.line(chain,fill=color,width=8 if j else 13,joint='curve')
        for n,(x,y) in enumerate(chain):
            r=[12,15,11,7][n]
            d.ellipse((x-r,y-r,x+r,y+r),fill=color if n!=1 else '#172435',outline=color,width=6)
        if not j:
            x,y=chain[1]
            d.ellipse((x-25,y-25,x+25,y+25),outline=WHITE,width=2)
    return result.resize((480,276),Image.Resampling.LANCZOS)

def view(record,scenes,t,sign):
    pic=Image.new('RGB',(W,H),'#0c141f')
    draw=ImageDraw.Draw(pic)
    def text(x,y,label,color=WHITE,size=18):draw.text((x,y),label,fill=color,font=FONT[size],anchor='lm')
    row=record['rows'][t]
    angle=['正面','反面'][sign]
    text(20,23,'交接落空    /    '+['罗盘','青釉杯'][record['i']]+'    /    '+angle,WHITE,23)
    text(527,23,'四手和道具   ·   固定机位',MUTE)
    text(1024,23,'给方掌心   ·   同一路径跟拍',MUTE)
    text(1350,23,'F%02d    24 fps'%t,LAYER)
    for j,label in enumerate(('before','both')):
        states,path=scenes[label]
        state=states[t]
        y=50+j*319
        pic.paste(links(state),(16,y))
        with path.open('rb') as f:
            f.seek((4*t+sign*2)*SIZE)
            for i in range(2):
                pic.paste(Image.frombytes('RGB',(480,276),f.read(SIZE)),(512+i*496,y))
        text(31,y+20,'俯视   /   '+record.get('labels',['落地包原样','肘位和松手缓出'])[j],WHITE if not j else LAYER)
        stats=row[label]
        text(20,y+295,'腕弯 %.1f°     相对腕转 %.1f°     肘移动 %.1f mm'%(
            stats['bendDeg'],stats['relativeDeg'],stats['elbowStepMm']),WHITE,16)
        text(527,y+295,'实物最低点  %.2f mm     '%row['lowestYmm']+('已离手' if not row['owner'] else '持有'),MUTE,16)
        text(1024,y+295,'指面最大步长  %.2f mm     手物间隙  %.2f mm'%(
            stats['fingerStepMm'],stats['gapMm']),WHITE if not j else LAYER,16)
    text(20,689,'● 递出方',GIVE,16)
    text(134,689,'● 接收方',TAKE,16)
    text(253,689,'白圈标出递出方的肘部。右侧用颜色区分五指。实采网格重绘，俯视仅画肩、肘、腕和掌心。',MUTE,16)
    return pic

def film(audit):
    out=fresh('film')
    run=read(audit/'report.json')
    clips=[prepare(out,audit,run,spec) for spec in run['clips']]
    encode(out,audit,clips)

def encode(out,audit,clips):
    report={}
    for sign,name in enumerate(['front','reverse']):
        movie=out/(name+'.mp4')
        args=['ffmpeg','-loglevel','error','-nostdin','-n','-filter_threads','1','-threads','1','-f','rawvideo',
            '-pix_fmt','rgb24','-s',f'{W}x{H}','-r','24','-i','-','-an','-c:v','libx264','-preset','veryfast',
            '-threads','1','-crf','16','-pix_fmt','yuv420p','-movflags','+faststart',movie]
        with subprocess.Popen(args,cwd=out,stdin=subprocess.PIPE) as proc:
            for record,scenes in clips:
                assert record['fps']==24
                for t in range(record['frames']):
                    pic=view(record,scenes,t,sign)
                    if t in (record['exchange'],record['firstFree'],record.get('atImpact',{}).get('tick'),*record.get('stills',[])):
                        pic.save(out/f"{name}-{record['i']}-{t}.png")
                    proc.stdin.write(pic.tobytes())
            proc.stdin.close()
            assert proc.wait()==0
        stream=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_streams','-of','json',movie]))['streams'][0]
        assert stream['avg_frame_rate']=='24/1' and int(stream['nb_frames'])==sum(s['frames'] for s,_ in clips)
        report[name]=dict(frames=int(stream['nb_frames']),fps=stream['avg_frame_rate'],sha=digest(movie))
    write(out/'report.json',dict(audit=audit.name,raster=digest(RASTER),films=report))
    print(report)

if __name__=='__main__':film(local(sys.argv[1]))
