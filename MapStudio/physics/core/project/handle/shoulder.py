"""Native upper-chain offsets fade fully away at exchange and before release."""
from focus import *
from filter import check
def choices(d):
    cue,=d['handoffs']
    t=cue['frame']
    a,b=axes(d)
    r=min(round(.19*d['fps']),cue['approach']//2,(cue['carryEnd']-1-t)//2)
    ticks=list(range(t-2*r,t+2*r+1))+[cue['carryEnd']-1]
    tests=[dict(tag='raw',keys=[],ticks=ticks)]
    for theta in [135,180]:
        axis=np.cos(np.deg2rad(theta))*a+np.sin(np.deg2rad(theta))*b
        base=dict(balance=True,angle=30,axis=point(axis),ticks=ticks)
        tests.append(dict(tag=f'{theta}_base',keys=[],**base))
        for joint in ['Shoulder','UpperArm']:
            for j in range(3):
                for deg in [-15,15]:
                    x=[0,0,0];x[j]=deg
                    edits=[]
                    for direction in [-1,1]:
                        moved=dict(cue,frame=t+direction*r,id=cue['id']+str(direction))
                        edits.append(pose(moved,d['fps'],{joint:x},r))
                    tests.append(dict(tag=f'{theta}_{joint}_{"xyz"[j]}{deg}',keys=edits,**base))
    return tests
def evaluate(out):
    stats={}
    for k,d in originals().items():
        r=check(out,k,d)
        strength=long_scores(out,k,d)
        t=d['handoffs'][0]['frame']
        stats[k]={}
        for tag,steps in r.items():
            gap=lambda sign:min(min(x['hands'],x['toProp']) for x in steps if (x['tick']-t)*sign>=0)
            row=strength[tag]
            stats[k][tag]=dict(**row,incoming=gap(-1),outgoing=gap(1),steps=steps)
            print(k,tag,*[round(float(v),2) for v in [gap(-1),gap(1),row['maxBend'],row['maxWorld'],row['maxRelative'],row['otherTurn']]],flush=True)
    write(out/'clearance.json',stats)
if __name__=='__main__':
    out=run(local(sys.argv[1]),{k:choices(d) for k,d in originals().items()},'arms')
    evaluate(out)
