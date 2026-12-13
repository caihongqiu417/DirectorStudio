"""Same-scale 24 fps comparisons of recorded surface and skeletal motion."""
from setup_skin import OUT, load, REVERSED
import sys
from take import cases, Take, np
from film import encode, text, Image, ImageDraw, INK, DIM, A, B, WARN

LABEL={"before":"原版    道具限位 2 mm","first":"第一版    整手凸包","final":"第二版    分指避让",
       "swept":"第三版    帧间避让","rewind":"倒序重采    帧间避让","miss":"道具单独移位    无持有","swap":"整组镜像换位",
       "mirror":"整组镜像换位","moved":"道具单独移位    无持有","reverse":"倒序重采    分指避让","source":"关闭交接约束"}
BG="#101722"


def header(take,t,title,slow,reverse):
    im=Image.new("RGB",(1280,720),BG)
    d=ImageDraw.Draw(im)
    text(d,(26,17),take.name+"   /   "+title,INK,26,True)
    text(d,(532,26),"橙色递出    绿色接收    上排正面  ·  下排反打",DIM,17)
    text(d,(975,23),f"F {t:02d} / 51    24 fps    "+("倒序  " if reverse else "")+("0.5×" if slow else "1×"),B,19,True)
    return im,d


def show_mesh(take,jobs,slow=False,reverse=False):
    frames=[load(OUT/job/f"{take.index}-audit.json")["rows"] for job in jobs]
    probes=load(OUT/f"{take.index}-between.json")
    data=[np.memmap(OUT/job/f"{take.index}-views.rgb",mode="r",dtype=np.uint8,
                    shape=(take.n,2,218,400,3)) for job in jobs]
    for step in range(take.n):
        t=take.n-1-step if reverse else step
        if slow and abs(t-take.exchange)>9:
            continue
        im,d=header(take,t,"四手实测",slow,reverse)
        for i,job in enumerate(jobs):
            x=26+414*i
            row=frames[i][t]
            text(d,(x,73),LABEL[job],WARN if job=="first" else INK,19,True)
            owner=row["owner"]
            word="无支撑" if owner==None else f"支撑 {row['supportGapMm']:.3f} mm"
            text(d,(x+247,76),word,DIM if owner==None else A if owner==take.active[0] else B,16,True)
            for j in range(2):
                im.paste(Image.fromarray(data[i][step if job in REVERSED else t,j]),(x,110+222*j))
            for k,(what,count) in enumerate([("手与道具",row["object"]),("手与手",row["hands"])]):
                text(d,(x+213*k,574),what,DIM,17)
                text(d,(x+91+213*k,570),f"{count} 对",WARN if count else INK,20,True)
            text(d,(x,613),"掌垫到握点",DIM,17)
            for k,color in enumerate((A,B)):
                text(d,(x+125+93*k,610),f"{row['padsMm'][k]:.2f}",color,19,True)
            text(d,(x+335,613),"mm",DIM,17)
            seq=probes.get("swept" if job=="rewind" else "final" if job=="reverse" else job)
            interval=t-1 if reverse else t
            if seq is not None and 0<=interval<take.n-1:
                hits=[s["hits"] for s in seq if int(s["frame"])==interval]
                hands=sum(any(not k.endswith("-4") for k in h) for h in hits)
                obj=sum(any(k.endswith("-4") for k in h) for h in hits)
                text(d,(x,644),f"至下一帧插值    手与道具 {obj}/3    手与手 {hands}/3",WARN if hits else DIM,15)
        text(d,(26,684),"CPU 重绘烘焙蒙皮与道具    /    网格 5 cm    /    支撑取持有手到道具的最小表面间隙    /    插值按世界顶点估算",DIM,16)
        if not slow and t in (19,20,21,24,30,31):
            im.save(OUT/jobs[-1]/f"{take.index}-F{t}.png")
        yield im
        if slow:
            yield im


def skeleton(d,rig,center,x,y,sign,active):
    # Fixed scale and camera for both actors and all edits. A small side angle
    # separates the two hands without concealing displacement along world Z.
    d.rectangle((x,y,x+399,y+217),fill="#182231")
    def p(v):
        h=v-center
        return (x+200+sign*(h[0]*.925+h[2]*.38)*123,y+201-123*h[1]+sign*(h[2]*.925-h[0]*.38)*9)
    for pos in range(0,400,31):
        d.line((x+pos,y+190,x+pos,y+210),"#29374b")
    d.line((x,y+201,x+399,y+201),"#50647a")
    for h in range(4):
        shoulder,elbow,wrist,finger,hip,chest,foot,clav=[p(v[:3]) for v in rig[h]]
        c=A if h<2 else B
        co=c if h in active else "#8395af"
        d.line([foot,hip,chest,clav,shoulder],fill=c,width=2)
        d.line([shoulder,elbow,wrist,finger],fill=co,width=3)
        for (cx,cy) in (elbow,wrist,foot):
            d.ellipse((cx-2,cy-2,cx+2,cy+2),fill=co,outline=BG,width=1)
        if h in active:
            for (cx,cy) in (elbow,wrist):
                d.ellipse((cx-3,cy-3,cx+3,cy+3),fill=co,outline=INK,width=1)


def show_rig(take,last):
    jobs=["source","before",last]
    rigs=[take.joints(j) for j in jobs]
    from take import angles
    measured=[[angles(r[:,i]) for i in take.active] for r in rigs]
    center=rigs[1][:,:,4,:3].mean(axis=(0,1))*[1,0,1]
    for t in range(take.n):
        im,d=header(take,t,"肩肘与腕部轨迹",False,False)
        for i,job in enumerate(jobs):
            x=26+414*i
            text(d,(x,73),LABEL[job],INK,19,True)
            for j,sign in enumerate((-1,1)):
                skeleton(d,rigs[i][t],center,x,110+222*j,sign,take.active)
            if job==last:
                shift=np.linalg.norm(rigs[i][t,take.active,1,:3]-rigs[1][t,take.active,1,:3],axis=1)
                text(d,(x,646),f"相对原版的肘位变化     {shift[0]*100:.1f}  /  {shift[1]*100:.1f} cm",DIM,14)
            text(d,(x,564),"角度          弯折          世界帧差          前臂帧差",DIM,16)
            for k,role in enumerate(["递出","接收"]):
                c=A if k==0 else B
                text(d,(x,597+31*k),role,c,17,True)
                for dx,metric in zip((80,187,317),("bend","world","relative")):
                    text(d,(x+dx,597+31*k),f"{measured[i][k][metric][t]:.1f}°",c,17,True)
        text(d,(26,674),"固定全身范围    /    实测关节连线    /    髋与脚之间省略膝盖    /    白圈标出递接侧肘腕    /    灰线为另外两只手",DIM,17)
        if t in (16,20,24,30,32):
            im.save(OUT/last/f"{take.index}-rig-F{t}.png")
        yield im


if __name__=="__main__":
    takes=[Take(t) for t in cases()]
    assert all(t.fps==24 for t in takes)
    def shots(fn,*args,**kwargs):
        for take in takes:
            yield from fn(take,*args,**kwargs)
    if "swept" in sys.argv:
        prefix="swept/"
        group=["before","final","swept"]
        changes=["swept","swap","miss"]
        reverse="rewind"
    else:
        prefix=""
        group=["before","first","final"]
        changes=["final","mirror","moved"]
        reverse="reverse"
    encode(prefix+"arms-24fps.mp4",shots(show_rig,group[-1]))
    encode(prefix+"review-24fps.mp4",shots(show_mesh,group))
    encode(prefix+"changes-24fps.mp4",shots(show_mesh,changes))
    encode(prefix+"reverse-24fps.mp4",shots(show_mesh,group[:2]+[reverse],reverse=True))
    encode(prefix+"contact-half.mp4",shots(show_mesh,group,slow=True))
