"""Same-camera front and reverse material views at the source frame rate."""
import subprocess,io,hashlib
from check import (Path,sys,sha,need,read,inputs,archive,GLB,Skin,triangles,
                   bind,decode,apply,np)
from skin import HERE,vec
sys.path.insert(0,str(HERE.parent/'releaseaudit'))
from film import render,rig,text,Image,ImageDraw,BG,BOARD,GOLD,AQUA,WHITE,DIM,W
from extract import read_frame

def panel(k,t,rows,world,before,after,center,sign):
    pic=Image.new('RGB',(1408,650),BG)
    d=ImageDraw.Draw(pic)
    r=rows[t]
    text(d,23,11,('罗盘' if k=='0' else '青釉杯')+'    /    双指握持',WHITE,25)
    text(d,810,15,('正面' if sign>0 else '反面')+'    同机位     递出手近景     24 帧 / 秒',DIM,18)
    text(d,1270,11,f'F{t:02} / 51',AQUA,23)
    for i,label in enumerate(['双人全身骨架    /    原动作','原生实采    /    已校准道具','旋转预览    /    蒙皮估计']):
        x=16+i*464
        d.rounded_rectangle((x,54,x+W,430),10,fill=BOARD)
        text(d,x+14,63,label)
        if i==0:
            rig(d,world[t],sign)
            text(d,32,391,'递出方',GOLD)
            text(d,142,391,'接收方',AQUA)
        else:
            pic.paste(render(before if i==1 else after,center,sign),(x,95))
            key='before' if i==1 else 'after'
            if 'fingers' in r:
                msg='指腹估计    拇指 %.2f mm     食指 %.2f mm'%tuple(a[key]['patch'] for a in r['fingers'])
            else:msg='缓入或缓出' if 'afterSelf'in r else '原动作'
            text(d,x+12,391,msg,GOLD if i==1 else AQUA)
    text(d,21,449,'局部指节最大调整角',WHITE,20)
    text(d,490,449,'%.1f°'%r['angle'],AQUA,20)
    text(d,960,449,'指节最大帧间变化    %.1f°'%r['step'],DIM,18)
    x=lambda i:50+25.5*i
    y=lambda angle:573-2.1*angle
    for val in [0,20,40]:
        d.line((x(0),y(val),x(51),y(val)),'#425166',2)
        text(d,9,y(val)-12,str(val),DIM,14)
    d.line([(x(row['tick']),y(row['angle']))for row in rows],AQUA,3)
    d.line((x(t),484,x(t),577),WHITE,2)
    for i in [0,6,9,12,15,20,24,29,35,38,44,51]:text(d,x(i)-13,578,f'F{i}',DIM,15)
    text(d,21,610,'白色为道具。角度按原手势的局部增量计算。指腹片区按末节权重和朝向估算，手套指根仍有交叉。',DIM)
    return pic

def movie(job,out,sign):
    label='front'if sign>0 else 'back'
    args=['ffmpeg','-nostdin','-loglevel','error','-n','-filter_threads','1','-threads','1','-f','rawvideo',
          '-pix_fmt','rgb24','-s','1408x650','-r','24','-i','-','-an','-c:v','libx264','-threads','1',
          '-crf','16','-preset','veryfast','-pix_fmt','yuv420p','-movflags','+faststart',str(out/(label+'.mp4'))]
    with subprocess.Popen(args,stdin=subprocess.PIPE) as writer:
        for k in '01':
            asset,states,actor,slot,cue,report,labels=inputs(job,k)
            target=out/(k+'.target.json')
            plan=read(target)
            check=read(out/(k+'.check.json'))
            need(check['target']==sha(target),'stale results')
            bind(plan,job,k,cue,report)
            world=read(job/(k+'.world.json'))
            need(world['fps']==24 and len(states)==52,'film fixture')
            for t,frame in archive(job,k,states,report):
                if t==0:sk=Skin(GLB(asset),actor(t),cue['giverHand'],frame,slot)
                meshes,_=read_frame(io.BytesIO(frame.raw),t,hashlib.sha256())
                if plan['frames'][t]['joints']:
                    x,b=sk.pose(actor(t),triangles(frame,slot))
                    delta=decode(t,plan['frames'][t],b)
                    y,_=sk.forward(x,b,delta)
                    apply(frame,slot,y[sk.indices])
                    changed,_=read_frame(io.BytesIO(frame.raw),t,hashlib.sha256())
                else:changed=meshes
                need(hashlib.sha256(frame.raw).hexdigest()==check['rows'][t]['geometry'],'frame mismatch')
                center=vec(states[t]['row']['hands'][slot]['palm'])
                pic=panel(k,t,check['rows'],world['frames'],meshes,changed,center,sign)
                if t==12:pic.save(out/(k+'-'+label+'.png'))
                writer.stdin.write(pic.tobytes())
            print(label,k,flush=True)
    need(writer.returncode==0,'encoder failure')

if __name__=='__main__':
    for sign in (1,-1):movie(Path(sys.argv[1]).resolve(),Path(sys.argv[2]).resolve(),sign)
