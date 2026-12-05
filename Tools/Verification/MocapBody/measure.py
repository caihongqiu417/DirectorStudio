"""从源 FK 定义支撑区间，和目标脚、膝肘弯曲与骨段方向比较。"""
import json,math,sys
from pathlib import Path
import numpy as np
def measure(path):
    d=json.loads(path.read_text('utf-8-sig'));rows=d['frames'];fps=d['fps']
    def array(key):return np.array([[[v[k] for k in 'xyz'] for v in row[key]] for row in rows])
    s,a=array('source'),array('target')
    length=lambda pose:sum(np.linalg.norm(pose[i+1]-pose[i]) for i in (13,14,16,17))
    s*=length(a[0])/length(s[0])
    def angular(x,y):
        uv=(x*y).sum(axis=-1)/(np.linalg.norm(x,axis=-1)*np.linalg.norm(y,axis=-1))
        return np.degrees(np.arccos(np.clip(uv,-1,1)))
    c={}
    for k,j in [('leftElbow',(6,7,8)),('rightElbow',(10,11,12)),('leftKnee',(13,14,15)),('rightKnee',(16,17,18))]:
        i,e,w=j
        angle=lambda arr:angular(arr[:,e]-arr[:,i],arr[:,w]-arr[:,e])
        err=np.abs(angle(a)-angle(s))
        c[k]={'medianDeg':float(np.median(err)),'p95Deg':float(np.percentile(err,95)),'maxDeg':float(err.max())}
    def basis(arr):
        side=arr[:,10]-arr[:,6];side=side/np.linalg.norm(side,axis=-1)[:,None]
        fwd=np.cross(side,np.array([0,1,0]));fwd=fwd/np.linalg.norm(fwd,axis=-1)[:,None]
        return np.stack([np.cross([0,1,0],fwd),np.tile([0,1,0],(len(arr),1)),fwd],axis=-1)
    sb,ab=basis(s),basis(a)
    for name,i,e in [('leftUpper',6,7),('rightUpper',10,11),('leftThigh',13,14),('spine',0,2)]:
        x=np.einsum('fi,fij->fj',s[:,e]-s[:,i],sb);y=np.einsum('fi,fij->fj',a[:,e]-a[:,i],ab)
        err=angular(x,y);c[name]={'p50DirectionDeg':float(np.median(err)),'p95DirectionDeg':float(np.percentile(err,95))}
    def yaw_step(b):
        heading=np.unwrap(np.arctan2(b[:,0,2],b[:,2,2]))
        return np.degrees(np.diff(heading))
    sy,ay=yaw_step(sb),yaw_step(ab)
    c['torsoYaw']={'sourceMaxDegPerFrame':float(np.abs(sy).max()),'targetMaxDegPerFrame':float(np.abs(ay).max()),
        'maxVelocityDifferenceDegPerFrame':float(np.abs(ay-sy).max())}
    c['pelvisYRangeCM']={'source':float(np.ptp(s[:,0,1])*100),'target':float(np.ptp(a[:,0,1])*100)}
    c['footplants']=[]
    for j in [15,18]:
        foot=s[:,j];speed=np.linalg.norm(np.diff(foot,axis=0)*fps,axis=-1)
        # 源踝必须接近该脚在这一段的最低位置，且低速连续至少 1/6 秒。保留原件自身的抖动作为对照。
        ground=np.percentile(foot[:,1],10);lock=(speed<.16)&(foot[1:,1]<ground+.045)
        for run in np.split(np.where(lock)[0],np.where(np.diff(np.where(lock)[0])!=1)[0]+1):
            if len(run)<max(4,fps//6):continue
            start,end=int(run[0]),int(run[-1]+1)
            def slip(arr):
                points=arr[start:end+1,j][:,[0,2]]
                return float(np.max(np.linalg.norm(points-points[0],axis=-1))*100)
            record=dict(foot=d['roles'][j],start=start,end=end,sourceDriftCM=slip(s),targetDriftCM=slip(a),
                minAnkleHeightCM=float(a[start:end+1,j,1].min()*100))
            field='leftSoleGap' if j==15 else 'rightSoleGap'
            gaps=[r[field]*100 for r in rows[start:end+1] if r.get('measuredSoles')]
            if gaps:record['shoeClearanceCM']=dict(min=min(gaps),median=float(np.median(gaps)),max=max(gaps))
            c['footplants'].append(record)
    c['rewindMM']=d['reverseMM']
    return c
if __name__=='__main__':
    out=Path(sys.argv[1]);report={}
    for path in out.glob('*/pose.json'):report[path.parent.name]=measure(path)
    print(json.dumps(report,indent=2));(out/'measures.json').write_text(json.dumps(report,indent=2),'utf-8')
