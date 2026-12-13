"""Depth-sorted material samples for comparing free-hand targets on the CPU."""
from avoid import unpack
from readback import load, OUT, np
from film import text, encode, A, B, DIM, WARN, INK, Image, ImageDraw


def samples(vertices,faces,color):
    v=vertices[faces]
    # Fixed barycentric samples, including skin vertices. Color is diagnostic.
    p=[v[:,0],v.mean(1)]
    if len(v)<5000:
        for i in range(3):
            p.extend([v[:,i]*.67+v[:,(i+1)%3]*.33, v[:,i]*.67+v[:,(i+2)%3]*.33])
    if len(v)<2500:
        for i in range(1,7):
            for j in range(1,8-i):
                p.append((v[:,0]*i+v[:,1]*j+v[:,2]*(8-i-j))/8)
    xyz=np.vstack(p)
    n=np.cross(v[:,1]-v[:,0],v[:,2]-v[:,0])
    n/=np.maximum(np.linalg.norm(n,axis=1,keepdims=True),1e-12)
    light=.50+.5*np.abs(n@np.array([-.4,.75,-.52]))
    rgb=(np.tile(light,len(p))[:,None]*color).astype("uint8")
    return xyz,rgb


def panel(clouds,center,rotation,offsets):
    w,h=594,430
    pixels=np.empty((h,w,3),dtype="uint8")
    pixels[:]=[24,34,49]
    for k in range(0,w,50):
        pixels[:,k]=[32,44,61]
    for k in range(0,h,50):
        pixels[k,:]=[32,44,61]
    proj=np.vstack([(p+off-center)@rotation for (p,_),off in zip(clouds,offsets)])
    colors=np.vstack([c for _,c in clouds])
    xy=np.rint(proj[:,:2]*1000+[w/2,h/2]).astype(int)
    ok=np.flatnonzero((xy[:,0]>=0)&(xy[:,1]>=0)&(xy[:,0]<w-1)&(xy[:,1]<h-1))
    order=ok[np.argsort(proj[ok,2])]
    x,y=xy[order].T
    rgb=colors[order]
    for dx,dy in [(0,0),(1,0),(0,1),(1,1)]:
        pixels[y+dy,x+dx]=rgb
    return Image.fromarray(pixels)


def frames():
    for no,(take,run) in enumerate(zip(load(OUT/"baseline.json"),load(OUT/"avoid.json"))):
        # Archive order identifies the two performing hand patches.
        hands=take["order"]
        clips=load(OUT/"edited.frames.json")[no]
        active=[hands.index(e["actorId"]+" "+e["side"][0].upper()) for e in clips["events"] if e["type"] in ("grasp.acquire","grasp.transfer")]
        data,faces=unpack(take,active)
        colors=[[252,176,105],[89,222,203],[205,217,248]]
        rot=np.array([[-1,0,0],[0,-.89,.456],[0,-.456,-.89]])
        for i,raw in enumerate(data):
            clouds=[samples(*x) for x in zip(raw,faces,colors)]
            center=np.array(take["rows"][i]["body"]["position"])+[0,.04,0]
            zero=np.zeros((3,3))
            offsets=zero.copy()
            for e in run["track"]:
                if e["tick"]==i:
                    slot=hands.index(e["actorId"]+" "+e["side"][0].upper())
                    offsets[active.index(slot)]=e["offset"]
            base=Image.new("RGB",(1280,720),"#101722")
            d=ImageDraw.Draw(base)
            text(d,(32,26),"避让预演   /   "+take["name"],INK,30,True)
            text(d,(430,33),"道具跟拍    ·    手部蒙皮采样    ·    每格 50 mm",DIM,18)
            text(d,(1056,32),f"F {i:02d} / 51     24 fps",B,19,True)
            text(d,(32,89),"原始双手",INK,21,True)
            text(d,(650,89),"平移空手的代理预览",B,21,True)
            base.paste(panel(clouds,center,rot,zero),(32,128))
            base.paste(panel(clouds,center,rot,offsets),(650,128))
            row=run["rows"][i]
            for j,key in enumerate(["original","preview"]):
                x=32+618*j
                text(d,(x,586),"双手相交三角面",DIM,18)
                text(d,(x+176,583),str(row[key])+" 对",WARN if row[key] else INK,21,True)
                obj=row[key+"Object"]
                text(d,(x+323,586),"手与道具相交",DIM,18)
                text(d,(x+476,583),str(sum(obj))+" 对",WARN if sum(obj) else INK,21,True)
            text(d,(32,645),hands[active[0]],A,18,True)
            text(d,(166,645),hands[active[1]],B,18,True)
            text(d,(308,645),"道具",INK,18)
            text(d,(648,645),f"空手偏移  {np.linalg.norm(offsets)*1000:.1f} mm     ·     未重算手臂与最终蒙皮",DIM,18)
            if i in (20,24,30,31):
                base.save(OUT/f"avoid-{no}-F{i}.png")
            yield base


if __name__=="__main__":
    encode("free-hand-24fps.mp4",frames())
