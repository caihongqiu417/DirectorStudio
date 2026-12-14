"""Matched CPU views using the original triangle buffers and the tested translation."""
from audit import (Path,sys,np,zstd,read_frame,load,digest,need,Buffer,hashlib,subprocess,
                   translated,io,vector)
sys.path.insert(0,str(Path(__file__).resolve().parent.parent/'releaseaudit'))
from film import render,rig,text,Image,ImageDraw,BG,BOARD,GOLD,AQUA,WHITE,DIM,W

def picture(k,t,rows,world,before,after,center,sign):
    pic=Image.new('RGB',(1408,696),BG)
    d=ImageDraw.Draw(pic)
    row=rows[t]
    text(d,20,11,['罗盘','青釉杯'][k]+'   /   持有时的表面间隙',WHITE,25)
    text(d,810,15,('正面' if sign>0 else '背面')+'    固定方向     递出手近景     24 帧 / 秒',DIM,18)
    text(d,1270,11,f'F{t:02} / 51',AQUA,23)
    for i,label in enumerate(['双人全身    /    演员原轨不变','三键退手版    /    原始实采','平移预览    /    重算物件网格']):
        x=16+i*464
        d.rounded_rectangle((x,54,x+W,430),10,fill=BOARD)
        text(d,x+14,63,label)
        if i==0:
            rig(d,world[t],sign)
            text(d,32,391,'递出方',GOLD)
            text(d,142,391,'接收方',AQUA)
        else:
            pic.paste(render(before if i==1 else after,center,sign),(x,95))
            suffix='Before' if i==1 else 'After'
            value=row['skin'+suffix]
            message=f'{value:.3f} mm' if value is not None else '至少 16 mm'
            text(d,x+14,392,'手面 '+message,GOLD if i==1 else AQUA)
            text(d,x+233,392,'掌垫 %.2f mm'%row['pad'+suffix],DIM)
    offset=np.linalg.norm(row['delta'])*1000
    text(d,22,449,'手面到实物的最小距离',WHITE,20)
    text(d,369,450,'原始轨迹',GOLD)
    text(d,565,450,'预览',AQUA)
    text(d,762,450,'超过 6 mm 截顶',DIM)
    text(d,1079,448,f'本帧平移 {offset:.3f} mm',AQUA,20)
    def x(tick):return 50+25.5*tick
    def y(mm):return 607-18*min(6,mm)
    for value in [0,1.5,3,6]:
        d.line((x(0),y(value),x(51),y(value)),'#425166')
        text(d,9,y(value)-11,str(value),DIM,14)
    for name,c,width in [('skinBefore',GOLD,4),('skinAfter',AQUA,2)]:
        d.line([(x(r['tick']),y(r[name] if r[name] is not None else 6))for r in rows],c,width)
    d.line((x(t),489,x(t),610),WHITE,2)
    for j in [0,6,9,12,15,20,24,29,35,38,44,51]:text(d,x(j)-15,617,f'F{j}',DIM,15)
    text(d,22,655,'近景使用同一机位，两列只改变实物平移。手套贴近时，掌垫和手指仍可离开表面。预览未写进工程。',DIM)
    return pic

def generate(job,sign):
    root=job.parents[1]
    label='front' if sign>0 else 'back'
    target=job/(label+'.mp4')
    need(not target.exists(),'new output only')
    args=['ffmpeg','-nostdin','-loglevel','error','-n','-filter_threads','1','-threads','1','-f','rawvideo',
        '-pix_fmt','rgb24','-s','1408x696','-r','24','-i','-','-an','-c:v','libx264','-threads','1',
        '-crf','16','-preset','veryfast','-pix_fmt','yuv420p','-movflags','+faststart',str(target)]
    with subprocess.Popen(args,stdin=subprocess.PIPE) as writer:
        for k in '01':
            binding=load(job/'binding.json')[k]
            scan=job/(k+'.scan.json')
            need(digest(scan.read_bytes())==binding['scan'],'scan digest')
            evidence=load(root/'releaseaudit/review-GEXRmn'/(k+'.retreat.evidence.json'))
            archive=root/evidence['source']
            need(archive.resolve().is_relative_to(root/'retreat'),'source')
            scan=load(scan)
            world=root/'retreat/world-1opy8km6'
            verified=load(world/'verified.json')[int(k)]
            need(verified['copy']==scan['copy']==binding['copy'],'actor capture')
            need(verified['duration']==52 and verified['fps']==24,'movie rate')
            def captured(field):
                path=world/(k+'.'+field+'.json')
                need(digest(path.read_bytes())==verified[field],'wrong pose')
                return load(path)
            states=captured('states')['states']
            body=captured('world')['frames']
            before,after=hashlib.sha256(),hashlib.sha256()
            with zstd.open(archive,'rb') as stream:
                for t,r in enumerate(scan['rows']):
                    buffer=Buffer(stream)
                    meshes,_=read_frame(buffer,t,before)
                    delta=np.array(r['delta'])*[-1,1,1]
                    if np.any(delta):
                        translated(buffer.bytes,delta)
                        shifted,sha=read_frame(io.BytesIO(buffer.bytes),t,after)
                    else:
                        after.update(buffer.bytes)
                        shifted,sha=meshes,digest(buffer.bytes)
                    need(sha==r['geometry'],'frame geometry')
                    center=vector(states[t]['row']['hands'][evidence['rolePairs']['giver'][0]]['palm'])
                    pic=picture(int(k),t,scan['rows'],body,meshes,shifted,center,sign)
                    if r['skinBefore'] is not None and np.any(delta) and r['skinBefore']>4.4:
                        pic.save(job/(k+'-'+label+'-'+str(t)+'.png'))
                    writer.stdin.write(pic.tobytes())
            need(before.hexdigest()==scan['original'] and after.hexdigest()==binding['candidate'],'stream verification')
            print(label,k,flush=True)
    need(writer.returncode==0,'encoder')

if __name__=='__main__':
    job=Path(sys.argv[1]).resolve()
    need(job.parent.name=='holdfit','output')
    for s in [1,-1]:generate(job,s)
