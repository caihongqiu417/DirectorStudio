"""Matched native full-hand and enlarged knuckle views of both sampled clips."""
import hashlib,subprocess
from solveglove import (sys,Path,HERE,setup,read,sha,need,np,gzip,normal,vec)
from skin import NAMES
from checkglove import indices
sys.path.insert(0,str(HERE.parent/'releaseaudit'))
from film import render,rig,text,Image,ImageDraw,BG,BOARD,GOLD,AQUA,WHITE,DIM,RED,W,H
from extract import read_frame,Mesh

def root_view(hand,joints,side,labels,sign,draw):
    point={j['name']:vec(j['position'])for j in joints}
    roots=np.stack([point[side+s+'1']for s in NAMES[1:]])
    mids=np.stack([point[side+s+'2']for s in NAMES[1:]])
    x=normal((roots[-1]-roots[0])*sign)
    direction=normal((mids-roots).mean(0))
    z=normal(np.cross(x,direction))
    y=np.cross(z,x)
    center=roots.mean(0)*.63+mids.mean(0)*.37
    basis=np.stack([x,y,z],1)
    scale=3.
    forward=normal(np.array([.84,.38,-.54]))
    right=normal(np.cross(forward,[0,1,0]))
    up=np.cross(right,forward)
    view=np.stack([right,up,forward],1)
    local=((hand.tri-center)@basis)*scale
    mesh=Mesh(local@view.T,hand.labels)
    image=render([mesh],np.zeros(3),1)
    if not draw:return image
    # A line is shown through the material to locate an internal crossing.
    ij=indices(hand.tri,hand.tri,labels)
    if not len(ij):return image
    d=ImageDraw.Draw(image)
    def screen(p):return (W/2+1260*p[0],H/2-1260*p[1])
    for i,j in ij:
        hits=[]
        for a,b in [(local[i],local[j]),(local[j],local[i])]:
            u,v=b[1]-b[0],b[2]-b[0]
            n=np.cross(u,v)
            for q in range(3):
                e=a[(q+1)%3]-a[q]
                den=e@n
                if abs(den)<1e-20:continue
                t=(b[0]-a[q])@n/den
                if t<0 or t>1:continue
                hit=a[q]+e*t
                a1=np.cross(hit-b[0],v)@n
                a2=np.cross(u,hit-b[0])@n
                if a1>=0 and a2>=0 and a1+a2<=n@n:hits.append(hit)
        if len(hits)>=2:
            d.line([screen(hits[0]),screen(hits[-1])],fill='#ff426c',width=3)
    return image

def graphic(k,t,old,new,body,hand,center,side,labels,slot,row,window,sign):
    a,b,ramp=window
    board=Image.new('RGB',(1408,824),BG)
    d=ImageDraw.Draw(board)
    text(d,20,10,('罗盘' if k=='0'else '青釉杯')+'   /   指根避让',WHITE,26)
    text(d,722,14,('正面'if sign>0 else '反面')+'    原生手面     同机位     24 帧 / 秒',DIM,19)
    text(d,1267,10,f'F{t:02} / 51',AQUA,24)
    for i,label in enumerate(['原生骨架    /    两位演员','修改前    /    只调整拇指和食指','修改后    /    另三指协同']):
        left=16+464*i
        d.rounded_rectangle((left,54,left+448,390),12,fill=BOARD)
        d.rounded_rectangle((left,402,left+448,756),12,fill=BOARD)
        text(d,left+15,63,label,WHITE,18)
        if not i:
            rig(d,body,sign)
            continue
        meshes=old if i==1 else new
        board.paste(render(meshes,center,sign),(left,99))
        text(d,left+15,416,'指根放大    /    同一掌心坐标',DIM)
        board.paste(root_view(meshes[slot],hand['joints'],side,labels,sign,row is not None),(left,453))
    text(d,34,415,'不同手指间的相交面',WHITE,21)
    status='协同握持'if a<=t<=b else '过渡'if row else '原动作'
    text(d,321,415,status,AQUA if a<=t<=b else GOLD,20)
    if row:
        for idx,(tag,name) in enumerate([('pairs','五指间十组'),('palm','掌缘与手指'),
                                         ('sameLabelSameMaterial','同材质折叠'),('sameDigitCuff','同指收口与皮肤')]):
            y=474+49*idx
            text(d,34,y,name,DIM,18)
            text(d,241,y,str(row['previous'][tag]),GOLD,20)
            text(d,315,y,'→',DIM,20)
            text(d,367,y,str(row['now'][tag]),AQUA,20)
        text(d,34,684,'单位为相交面配对数',DIM,16)
        text(d,34,713,'过渡段仍可能交叉',GOLD,16)
    else:
        text(d,34,490,'此帧未叠加指根修正',WHITE,20)
        text(d,34,543,'保留原作的交接与松手',DIM,18)
        text(d,34,596,'原动作仍有交叉',GOLD,18)
    text(d,22,776,'红线透视显示不同手指的交线。放大图中隐藏道具，只看手面。F3–20 复核整帧和四分之一帧，手套收口、掌缘及折叠另计。',DIM,17)
    return board

def generate(root,job,out,sign):
    label='front'if sign>0 else 'back'
    args=['ffmpeg','-nostdin','-loglevel','error','-n','-filter_threads','1','-threads','1','-f','rawvideo',
          '-pix_fmt','rgb24','-s','1408x824','-r','24','-i','-','-an','-c:v','libx264','-threads','1',
          '-crf','16','-preset','veryfast','-pix_fmt','yuv420p','-movflags','+faststart',str(out/(label+'.mp4'))]
    with subprocess.Popen(args,stdin=subprocess.PIPE)as writer:
        for k in '01':
            base,prior,asset,states,actor,slot,cue,report,labels,old=setup(root,k)
            origin=read(out/(k+'.origin.json'))
            check=out/(k+'.check.json')
            need(sha(check)==origin['measurement']and sha(job/'receipt.json')==origin['capture'],'receipt mismatch')
            scan=read(check)
            rows={r['tick']:r for r in origin['rows']}
            world=read(job/(k+'.world.json'))
            need(world['fps']==24 and len(states)==52,'fixture fps')
            with gzip.open(prior/(k+'.mesh.gz'),'rb')as f,gzip.open(job/(k+'.mesh.gz'),'rb')as g:
                for t,state in enumerate(states):
                    previous,_=read_frame(f,t,hashlib.sha256())
                    current,digest=read_frame(g,t,hashlib.sha256())
                    need(digest==scan['rows'][t]['geometry'],'native geometry')
                    center=vec(state['row']['hands'][slot]['palm'])
                    pic=graphic(k,t,previous,current,world['frames'][t],actor(t),center,cue['giverHand'],
                                labels,slot,rows.get(t),scan['window'],sign)
                    if t==14:pic.save(out/(k+'-'+label+'.png'))
                    writer.stdin.write(pic.tobytes())
            print(label,k,flush=True)
    need(writer.returncode==0,'encoder failure')

if __name__=='__main__':
    for sign in [1,-1]:generate(*(Path(p).resolve(strict=True)for p in sys.argv[1:4]),sign)
