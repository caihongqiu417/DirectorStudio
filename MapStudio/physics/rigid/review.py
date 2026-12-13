"""CPU-only proof render of cached simulation frames. No source assets or project changes."""
from pathlib import Path
import json, math, os, subprocess, sys
import numpy as np
import cv2

cv2.setNumThreads(1)
folder = Path(os.environ.get("RIGID_HOME", Path.cwd()))/"review"
W,H = 640,496
def color(s):
    return np.array(list(bytes.fromhex(s.lstrip("#"))),np.float32)
def txt(im,s,x,y,size=.46,c=(224,235,238),w=1):
    cv2.putText(im,s,(x,y),cv2.FONT_HERSHEY_SIMPLEX,size,c,w,cv2.LINE_AA)
def matrix(q):
    x,y,z,w=q
    return np.array([[1-2*y*y-2*z*z,2*(x*y-w*z),2*(z*x+w*y)],
                     [2*(x*y+w*z),1-2*x*x-2*z*z,2*(y*z-w*x)],
                     [2*(z*x-w*y),2*(y*z+w*x),1-2*x*x-2*y*y]])
unit=np.array([[2*((i>>k)&1)-1 for k in range(3)] for i in range(8)])
sun=np.array([-.39,.82,.4])
def region(lo,hi):
    x,y=np.maximum(np.floor(lo[:2]-1).astype(int),0)
    u,v=np.minimum(np.ceil(hi[:2]+2).astype(int),[W,H])
    if u<=x or v<=y:return None
    return (slice(y,v),slice(x,u))
class View:
    def __init__(self,yaw,pitch,scale,target):
        s,c=math.sin(yaw),math.cos(yaw)
        u,v=math.sin(pitch),math.cos(pitch)
        self.cam=np.array([[c,0,-s],[s*u,-v,c*u],[s*v,u,c*v]])
        self.origin=np.array([W*.5,H*.51,0])-self.cam@target*scale
        self.scale=scale
        self.light=self.cam@sun
        self.rgb=np.full((H,W,3),[224,229,226],np.uint8)
        self.depth=np.full((H,W),-1e5,np.float32)
        for x in np.arange(-5,5,.5):
            for a,b in [([x,0,-6],[x,0,6]),([-6,0,x],[6,0,x])]:
                cv2.line(self.rgb,tuple(self.project(a)[:2].astype(int)),tuple(self.project(b)[:2].astype(int)),
                         (209,215,212),1,cv2.LINE_AA)
    def project(self,p):
        return np.asarray(p)@self.cam.T*self.scale+self.origin
    def box(self,center,size,q,tint):
        rotation=matrix(q)
        pts=self.project(unit*(np.array(size)*.5)@rotation.T+center)
        for k,n in enumerate(rotation.T):
            sign=1 if (self.cam@n)[2]>0 else -1
            normal=self.cam@n*sign
            if normal[2]<1e-5:continue
            face=pts[unit[:,k]==sign][[0,1,3,2]]
            r=region(face.min(0),face.max(0))
            if not r: continue
            y,x=r
            mask=np.zeros(self.depth[r].shape,np.uint8)
            cv2.fillConvexPoly(mask,np.rint(face[:,:2]-[x.start,y.start]).astype(np.int32),1)
            v,u=np.ogrid[y,x]
            z=(face[0]@normal-u*normal[0]-v*normal[1])/normal[2]
            keep=(mask!=0)&(z>self.depth[r])
            self.depth[r][keep]=z[keep]
            self.rgb[r][keep]=np.minimum(255,tint*(.70+.42*max(0,self.light@normal)))
    def capsule(self,a,b,radius,tint):
        p=self.project(a)
        d=self.project(b)-p
        radius*=self.scale
        r=region(p+np.minimum(d,0)-radius,p+np.maximum(d,0)+radius)
        if not r:return
        y,x=np.ogrid[r]
        u,v=x-p[0],y-p[1]
        dx,dy,dz=d
        l=max(1e-8,dx*dx+dy*dy)
        t=(u*dx+v*dy)/l
        h=np.sqrt(np.maximum(0,radius**2-(u-t*dx)**2-(v-t*dy)**2))
        t=np.clip(t+dz*h/math.sqrt(l*(l+dz*dz)),0,1)
        x,y=u-dx*t,v-dy*t
        h2=radius**2-x*x-y*y
        z=np.sqrt(np.maximum(0,h2))
        depth=p[2]+t*dz+z
        keep=(h2>=0)&(depth>self.depth[r])
        shade=.65+.47*np.maximum(0,(self.light[0]*x+self.light[1]*y+self.light[2]*z)/radius)
        self.depth[r][keep]=depth[keep]
        self.rgb[r][keep]=np.minimum(255,shade[keep,None]*tint)
    def actor(self,j,i):
        suit=color(["#295478","#7b526d"][i%2])
        dark=color("#324352")
        palm=color("#e4ae84")
        def limb(a,b,r,c): self.capsule(j[a],j[b],r,c)
        limb("Pelvis","Chest",.126,suit)
        limb("LeftUpperArm","RightUpperArm",.081,suit)
        limb("Chest","Head",.06,palm)
        limb("Head","Head",.117,palm)
        for k in ["Left","Right"]:
            limb(k+"UpperArm",k+"Forearm",.053,suit)
            limb(k+"Forearm",k+"Hand",.041,suit*.89)
            limb(k+"Hand",k+"Hand",.046,palm)
            limb(k+"Thigh",k+"Shin",.076,dark)
            limb(k+"Shin",k+"Foot",.058,dark*.87)
            limb(k+"Foot",k+"Toes",.045,dark*.55)

class Clip:
    def __init__(self,name,title,source=folder):
        self.take=json.loads((source/(name+".project.json")).read_text())
        self.frames=json.loads((source/(name+".frames.json")).read_text())
        self.specs={b["id"]:b for b in self.take["config"]["bodies"]}
        self.title=title
    def draw(self,i,view):
        f=self.frames[i]
        j=f["rigid"]["joints"]
        focus=.33 if j else 0
        cam=View(-.18,.235,203,[0,.89,focus]) if view=="wide" else (
            View(math.pi+.23,.49,194,[0,.87,focus]) if view=="reverse"
            else View(-.57+1.06*i/len(self.frames),.68 if j else .49,309,[0,.926,focus]))
        for a in f["actors"]:
            for k in ("LeftFoot","RightFoot"):
                p=cam.project(a["joints"][k])
                cv2.ellipse(cam.rgb,tuple(p[:2].astype(int)+[0,9]),(32,7),0,0,360,(184,191,189),-1,cv2.LINE_AA)
        for b in f["bodies"]:
            if b["id"]=="floor":continue
            spec=self.specs[b["id"]]
            for part in spec.get("shapes") or [spec["shape"]]:
                center=b["position"]+matrix(b["rotation"])@part.get("offset",[0,0,0])
                cam.box(center,part["size"],b["rotation"],color(part.get("color",spec["color"])))
        for index,a in enumerate(f["actors"]):cam.actor(a["joints"],index)
        im=cam.rgb
        im[:46]=(28,46,58)
        im[-46:]=(28,46,58)
        im[-4:,:int(W*(i+1)/len(self.frames))]=(87,196,171)
        txt(im,self.title,18,29,.55,(244,239,221),1)
        txt(im,"F %03d  /  %d fps"%(i,self.take["fps"]),W-145,29)
        if j:
            label=lambda x: "STOP" if x["blocked"] else (x["limit"] or "free").upper()
            result="Swing   %.3f rad  %-5s    /    Rail   %.3f m  %-5s"%(j[0]["value"],label(j[0]),j[1]["value"],label(j[1]))
        else:
            n=sum(1 for b in f["bodies"] if b["id"].startswith("tile") and abs(b["rotation"][2])>.4)
            parcel=next((b for b in f["bodies"] if b["id"]=="parcel"),None)
            load="HELD" if f["rigid"]["holds"] else ("REST" if any(x["body"]=="parcel" for x in f["rigid"]["supports"]) else "FREE")
            result="Tiles   %d / 8    |    Parcel   %.3f m   %s"%(n,parcel["position"][1],load) if parcel else "Rigid   /   CPU"
        txt(im,result,17,H-19,.48)
        txt(im,view.upper(),W-98,H-19,.45,(115,213,186))
        return im

def encode(name,pairs,views,compare=False):
    clips=[(Clip(*a),Clip(*b)) for a,b in pairs]
    fps=clips[0][0].take["fps"]
    cmd=["ffmpeg","-v","error","-y","-f","rawvideo","-pix_fmt","rgb24","-s",f"{W*2}x{H}","-r",str(fps),"-i","-",
         "-an","-c:v","libx264","-threads","1","-preset","veryfast","-crf","16","-pix_fmt","yuv420p","-movflags","+faststart",str(folder/(name+".mp4"))]
    with subprocess.Popen(cmd,stdin=subprocess.PIPE) as proc:
        for left,right in clips:
            if compare and (left.take!=right.take or len(left.frames)!=len(right.frames)):
                raise ValueError("Before and after require identical inputs")
            for i in range(len(left.frames)):
                frame=np.concatenate([left.draw(i,views[0]),right.draw(i,views[1])],axis=1)
                frame[:,W-2:W+2]=(17,32,42)
                proc.stdin.write(frame.tobytes())
        proc.stdin.close()
        if proc.wait():raise RuntimeError(name)
    print(name,flush=True)

a=("counter","01   /   Counter     +     1.2 kg")
b=("cabinet","02   /   Cabinet     +     stops")
pairs=[(a,("shift","01   /   First tile shifted 216 mm")),(a,("mass","01   /   Same grip     +     22 kg")),
       (b,("clear","02   /   Stops moved clear"))]
if __name__=="__main__":
    jobs=sys.argv[1:] or ["wide","reverse","move"]
    for job in jobs:
        if job=="wide":encode("wide",pairs,["wide","wide"])
        elif job=="reverse":encode("reverse",[(a,a),(b,b)],["wide","reverse"])
        elif job=="move":encode("move",[(a,("mass","01   /   22 kg")),pairs[-1]],["move","move"])
        elif job=="custom":encode("custom",[(("custom","Edited"),("custom","Edited"))],["wide","move"])
        elif job=="before":encode("before",[(("tuningBefore","120 Hz   /   30 Hz contact"),a)],["move","move"])
        elif job=="compare":
            prior=Path(os.environ["RIGID_PRIOR_REVIEW"])
            comparisons=[((name,title+"    /    before",prior),(name,title+"    /    after"))
                         for name,title in [("counter","Chain"),("cabinet","Stops"),("clear","Clear travel")]]
            encode("compare",comparisons,["wide","wide"],True)
        else:raise ValueError(job)
