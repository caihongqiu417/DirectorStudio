"""Matched views of two measured vertex streams, with no predicted surface."""
import io
from verify import (sys,Path,read,sha,need,inputs,archive,Frame,vec,gzip,subprocess,hashlib,HERE)
sys.path.insert(0,str(HERE.parent/'releaseaudit'))
from film import render,rig,text,Image,ImageDraw,BG,BOARD,GOLD,AQUA,WHITE,DIM,W
from extract import read_frame

def graphic(k,t,rows,world,before,after,center,sign):
    image=Image.new('RGB',(1408,650),BG)
    d=ImageDraw.Draw(image)
    r=rows[t]
    text(d,23,11,('罗盘' if k=='0' else '青釉杯')+'    /    双指夹持实测',WHITE,25)
    text(d,765,15,('正面' if sign>0 else '反面')+'     同机位     原生最终手面     24 帧 / 秒',DIM,18)
    text(d,1270,11,f'F{t:02} / 51',AQUA,23)
    for i,label in enumerate(['双人全身骨架    /    保留原走位','修改前    /    只校准道具','修改后    /    加入六个指节的转动']):
        x=16+i*464
        d.rounded_rectangle((x,54,x+W,430),10,fill=BOARD)
        text(d,x+14,63,label)
        if i==0:
            rig(d,world[t],sign)
            text(d,32,391,'递出方',GOLD)
            text(d,142,391,'接收方',AQUA)
        else:
            image.paste(render(before if i==1 else after,center,sign),(x,95))
            key='before' if i==1 else 'actual'
            if 'fingers'in r:
                msg='指腹间隙    拇指 %.2f mm     食指 %.2f mm'%tuple(o[key]['patch']for o in r['fingers'])
            elif 'self'in r:msg='缓入或缓出'
            else:msg='保留原动作'
            text(d,x+12,391,msg,GOLD if i==1 else AQUA)
    text(d,23,446,'同手相交面数    /    露指与手套分开量',WHITE,20)
    text(d,560,448,'修改前',GOLD)
    text(d,685,448,'修改后',AQUA)
    if 'self'in r:
        s=r['self']
        text(d,943,448,'露指 %d → %d 对       其他 %d → %d 对'%(
            s['skin']['before'],s['skin']['after'],s['other']['before'],s['other']['after']),DIM)
    x=lambda i:50+25.5*i
    y=lambda v:574-2.4*v
    for val in [0,20,40]:
        d.line((x(0),y(val),x(51),y(val)),'#425166',2)
        text(d,9,y(val)-12,str(val),DIM,14)
    for field,color in [('before',GOLD),('after',AQUA)]:
        for key in ['skin','other']:
            d.line([(x(a['tick']),y(a['self'][key][field]))for a in rows if 'self'in a],color,3)
    d.line((x(t),481,x(t),577),WHITE,2)
    for i in [0,3,6,9,12,15,20,24,29,35,38,44,51]:text(d,x(i)-13,578,f'F{i}',DIM,15)
    text(d,21,610,'白色为道具。折线只覆盖改动段。指腹按末节弯曲侧分区。杯子握持时手套仍有交叉，部分相交面发生变化。',DIM)
    return image

def make(job,base,out,sign):
    label='front'if sign>0 else 'back'
    args=['ffmpeg','-nostdin','-loglevel','error','-n','-filter_threads','1','-threads','1','-f','rawvideo',
          '-pix_fmt','rgb24','-s','1408x650','-r','24','-i','-','-an','-c:v','libx264','-threads','1',
          '-crf','16','-preset','veryfast','-pix_fmt','yuv420p','-movflags','+faststart',str(out/(label+'.mp4'))]
    with subprocess.Popen(args,stdin=subprocess.PIPE)as writer:
        for k in '01':
            _,states,_,slot,_,report,_=inputs(base,k)
            check=out/(k+'.native.json')
            receipt=read(out/(k+'.worldcheck.json'))
            need(sha(check)==receipt['measurement'] and sha(job/'receipt.json')==receipt['receipt'],'measurement binding')
            rows=read(check)['rows']
            world=read(job/(k+'.world.json'))
            need(world['fps']==24 and len(rows)==52,'clip duration')
            with gzip.open(job/(k+'.mesh.gz'),'rb')as stream:
                for t,previous in archive(base,k,states,report):
                    current=Frame(stream,t)
                    need(previous.sha==rows[t]['original']and current.sha==rows[t]['geometry'],'wrong original frame')
                    before,after=[read_frame(io.BytesIO(f.raw),t,hashlib.sha256())[0]for f in (previous,current)]
                    center=vec(states[t]['row']['hands'][slot]['palm'])
                    pic=graphic(k,t,rows,world['frames'],before,after,center,sign)
                    if t==12:pic.save(out/(k+'-'+label+'.png'))
                    writer.stdin.write(pic.tobytes())
                need(not stream.read(1),'trailing frame')
            print(label,k,flush=True)
    need(writer.returncode==0,'encode failure')

if __name__=='__main__':
    for sign in [1,-1]:make(*(Path(v).resolve(strict=True)for v in sys.argv[1:4]),sign)
