"""Compare the same source phase rather than a swinging foot with a planted one."""
import numpy as np


def phase_metrics(current,base,phase,windows,hz,fps):
    n=len(phase)
    x,y=np.arange(n),np.arange(len(base))
    phase=np.asarray(phase,dtype=float)
    if not (len(current)==n and n>=2 and phase[0]==0 and phase[-1]==len(base)-1 and np.all(np.diff(phase)>0)):
        raise ValueError('表演重定时没有覆盖完整来源')
    metrics=dict(frames=n,baseFrames=len(base),maxDelayFrames=max(x-phase),maxRecoveryRate=max(np.diff(phase)),matched={})
    for joint in ('Pelvis','RightShin','LeftShin','RightFoot','LeftFoot','Chest','Head'):
        if joint not in current[0]['joints']:
            continue
        def path(frames):
            pts=np.array([v['joints'][joint][::2] for v in frames])
            return pts,np.r_[0.,np.cumsum(np.linalg.norm(np.diff(pts,axis=0),axis=1))]
        a,p=path(current)
        b,q=path(base)
        expected=np.stack([np.interp(phase,y,col) for col in b.T],axis=1)
        diff=1000*np.linalg.norm(a-expected,axis=1)
        record=dict(maxPathDeviationMM=max(diff),peakFrame=int(np.argmax(diff)),finalMM=diff[-1])
        metrics['matched'][joint]=record
        for key in ('loaded','backed'):
            span=windows['all'][key]['longest']
            if not span:
                continue
            lo,hi=span
            u,v=(lo-1)*fps/hz,hi*fps/hz
            i,j=np.interp([u,v],x,phase)
            old=(np.interp(j,y,q)-np.interp(i,y,q))*fps/(j-i)
            new=(np.interp(v,x,p)-np.interp(u,x,p))*fps/(v-u)
            record[key]=dict(current=[u,v],baseline=[i,j],oldMps=old,newMps=new,
                             ratio=new/old if old>1.e-5 else None)
    return metrics
