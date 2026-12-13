"""CPU-only orthographic review of saved world joints. No character model required."""
import argparse, json, math, os, subprocess, time
from pathlib import Path
import cv2 as cv
import numpy as np

cv.setNumThreads(1)
BASE = Path(os.environ.get('ACTOR_HOME',Path.home()/'Documents/ZaojingReview/CinePhysics-1213/actors'))
parser=argparse.ArgumentParser()
parser.add_argument('directory')
parser.add_argument('clips',nargs='+')
parser.add_argument('--view',choices=['fixed','reverse','orbit'],default='fixed')
parser.add_argument('--name',default='review')
parser.add_argument('--watch',action='store_true')
parser.add_argument('--inspect',type=int,nargs='*',default=[])
args=parser.parse_args()
folder=BASE/args.directory
file=folder/(args.name+'.mp4')
W,H=512,510
data=[]
for label in args.clips:
    name=label.split(':')[0]
    take=json.loads((folder/(name+'.json')).read_text())
    data.append((label,take))
fps=data[0][1]['fps']
count=len(data[0][1]['actors'])
assert all(len(t['actors'])==count and t['fps']==fps for _,t in data)

def put(img,text,x,y,size=.5,color=(235,239,241)):
    cv.putText(img,text,(x,y),cv.FONT_HERSHEY_SIMPLEX,size,color,1,cv.LINE_AA)

def render(tick,label,t,cam):
    raw=label.endswith(':raw')
    p=t['raw'][tick] if raw else t['actors'][tick]['joints']
    yaw,pitch,scale,center=cam
    side=np.array([math.cos(yaw),0,-math.sin(yaw)])
    axis=np.array([math.sin(yaw),0,math.cos(yaw)])
    forward=axis*math.cos(pitch)+np.array([0,math.sin(pitch),0])
    down=np.cross(side,forward)
    M=np.array([side,down,forward])*scale
    origin=np.array([W/2,H*.52,0])-M@center
    def pt(a):
        return tuple(np.round(a[:2]).astype(np.int32))
    def proj(pos):
        return M@pos+origin
    image=np.full((H,W,3),(37,38,33),np.uint8)
    floor=pt(proj([center[0],0,center[2]]))[1]
    image[floor-38:]=(46,47,40)
    for i in np.arange(-4,4,.25):
        for u,v in [([i,0,-4],[i,0,4]),([-4,0,i],[4,0,i])]:
            cv.line(image,pt(proj(u)),pt(proj(v)),(59,59,50),1,cv.LINE_AA)
    draw=[]
    def bone(a,b,r,c):
        start,end=proj(a),proj(b)
        parts=max(1,math.ceil(np.linalg.norm(start-end)/(scale*.055)))
        for i in range(parts):
            x=start+(end-start)*i/parts
            y=start+(end-start)*(i+1)/parts
            draw.append(((x[2]+y[2])/2,'rod',(pt(x),pt(y),max(2,round(r*scale)),c)))
    def box(o):
        x,y,z,w=o['rotation']
        R=np.array([[1-2*(y*y+z*z),2*(x*y-w*z),2*(x*z+w*y)],
                    [2*(x*y+w*z),1-2*(x*x+z*z),2*(y*z-w*x)],
                    [2*(x*z-w*y),2*(y*z+w*x),1-2*(x*x+y*y)]])
        a,b,c=o['halfExtents']
        pts=[proj(R@[u,v,k]+o['position']) for v in [-b,b] for u,k in [(-a,-c),(a,-c),(a,c),(-a,c)]]
        for idx,col in [([0,1,2,3],(81,114,150)),([4,5,6,7],(107,167,215))]+[([i,(i+1)%4,4+(i+1)%4,i+4],(73,111,151)) for i in range(4)]:
            poly=np.array([pt(pts[i]) for i in idx],np.int32)
            draw.append((np.mean([pts[i][2] for i in idx]),'poly',(poly,col)))
        if 'seat' in o.get('supports',[]):
            for u in [-a*.8,a*.8]:
                for v in [-c*.8,c*.8]:
                    top=R@[u,-b,v]+o['position']
                    bone(top,[top[0],.018,top[2]],.017,(64,95,131))
    for o in t['bodies'][tick]:
        if 'halfExtents' in o: box(o)
        else: bone(o['position'],o['position'],o['radius'],(84,90,237))
    main=(200,205,194) if raw else (196,197,88)
    hi=(235,239,225)
    hips=(np.array(p['LeftThigh'])+p['RightThigh'])/2
    shoulders=(np.array(p['LeftUpperArm'])+p['RightUpperArm'])/2
    bone(hips,p['Pelvis'],t['rig']['seat'],main)
    bone(p['Pelvis'],p['Chest'],.104,main)
    bone(p['Chest'],shoulders,.101,main)
    bone(shoulders,p['Head'],.049,hi)
    bone(p['Head'],np.array(p['Head'])+[0,.04,0],.094,hi)
    bone(p['LeftUpperArm'],p['RightUpperArm'],.062,main)
    for s in ['Left','Right']:
        a,b,c,d,e,f,g=[p[s+k] for k in ['Thigh','Shin','Foot','Toes','UpperArm','Forearm','Hand']]
        color=tuple(int(i*.72) for i in main) if s=='Right' else main
        for u,v,r in [(hips,a,.06),(a,b,.061),(b,c,.042),(e,f,.044),(f,g,.034)]:
            bone(u,v,r,color)
        bone(c,d,t['rig']['toe'],hi)
        bone(c,c,t['rig']['heel'],hi)
        bone(g,g,t['rig']['hand'],(124,211,248))
    # Painter order for this diagnostic only. All measurements use unprojected joints.
    for _,kind,obj in sorted(draw,key=lambda x:x[0]):
        if kind=='poly':
            cv.fillConvexPoly(image,*obj,lineType=cv.LINE_AA)
        else:
            x,y,r,col=obj
            cv.line(image,x,y,col,2*r,cv.LINE_AA)
            cv.circle(image,x,r,col,-1,cv.LINE_AA)
            cv.circle(image,y,r,col,-1,cv.LINE_AA)
    image[:46]=(27,29,25)
    image[H-34:]=(27,29,25)
    image[:,0:2]=(14,16,14)
    put(image,label.replace(':raw',' / FK').upper(),17,28,.58)
    put(image,f'F {tick:03}    {fps} FPS',345,27,.46)
    contacts=['FK   /   CONSTRAINTS OFF'] if raw else [c['side'][:1].upper()+('TOE' if c.get('toeRoll',0)>.001 else c['kind'].upper()) for c in t['channels'][tick]['contacts'] if c['touching']]
    put(image,'   '.join(contacts) or 'FREE',17,H-13,.44,(151,216,218))
    return image

def record():
    points=np.array([j['Pelvis'] for j in data[0][1]['raw']])
    center=(points.min(axis=0)+points.max(axis=0))/2
    center[1]=.87
    wide=np.ptp(points,axis=0)
    yaw=-1.03 if wide[2]>=wide[0]*.9 else -.53
    if args.view=='reverse': yaw+=math.pi
    scale=min(205,440/(np.max(wide)+.96))
    writer=subprocess.Popen(['ffmpeg','-hide_banner','-loglevel','error','-y','-f','rawvideo','-pix_fmt','bgr24',
        '-s',f'{W*len(data)}x{H}','-framerate',str(fps),'-i','-','-an','-c:v','libx264','-threads','1','-preset','veryfast','-crf','16','-pix_fmt','yuv420p','-movflags','+faststart',str(file)],stdin=subprocess.PIPE)
    try:
        for i in range(count):
            cam=(yaw,.12,scale,center)
            if args.view=='orbit':
                cam=(yaw+math.pi*2*i/count,.18,205,np.array([points[i,0],.87,points[i,2]]))
            im=np.hstack([render(i,k,t,cam) for k,t in data])
            writer.stdin.write(im.tobytes())
    finally:
        writer.stdin.close()
    assert writer.wait()==0

def watch():
    cap=cv.VideoCapture(str(file),cv.CAP_FFMPEG,[cv.CAP_PROP_N_THREADS,1])
    assert cap.isOpened() and abs(cap.get(cv.CAP_PROP_FPS)-fps)<.001
    start=time.perf_counter()
    diffs=[]
    last=None
    for i in range(count):
        ok,img=cap.read()
        assert ok
        if i in args.inspect:
            cv.imwrite(str(folder/(args.name+f'-{i:03}.png')),img)
        gray=cv.cvtColor(img,cv.COLOR_BGR2GRAY)
        if last is not None: diffs.append(float(cv.absdiff(last,gray).mean()))
        last=gray
        time.sleep(max(0,start+(i+1)/fps-time.perf_counter()))
    assert not cap.read()[0]
    cap.release()
    record={'decoded':count,'fps':fps,'elapsed':time.perf_counter()-start,'peakFrameDiff':int(np.argmax(diffs)+1)}
    print(file,record,flush=True)
    (file.with_suffix('.play.json')).write_text(json.dumps(record))
if args.watch: watch()
else: record()
