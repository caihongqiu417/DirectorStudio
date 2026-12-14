from route import *

def search(d):
    cue,=d['handoffs']
    t=cue['frame']
    r=min(round(.19*d['fps']),cue['approach']//2,(cue['carryEnd']-1-t)//2)
    ticks=list(range(t-cue['approach'],cue['carryEnd']))
    tests=[dict(tag='raw',keys=[],ticks=ticks)]
    a,b=axes(d)
    for theta,angle in [(165,30),(180,20),(180,30),(195,20),(195,30),(210,20),(210,30),(225,30)]:
        axis=np.cos(np.deg2rad(theta))*a+np.sin(np.deg2rad(theta))*b
        for strength in [0,15,25]:
            incoming=dict(cue,frame=t-r,giverHand=cue['receiverHand'],id=cue['id']+'receive')
            outgoing=dict(cue,frame=t+r,id=cue['id']+'give')
            receiver=pose(incoming,d['fps'],{'Shoulder':[0,-strength,0],'Hand':[0,0,strength]},r)
            giver=pose(outgoing,d['fps'],{'Shoulder':[0,12,0]},r)
            tests.append(dict(tag=f'arc_{theta}_{angle}_{strength}',keys=[giver] if strength else [],
                other=[receiver] if strength else [],balance=True,axis=point(axis),angle=angle,ticks=ticks))
    return tests
if __name__=='__main__':
    solve(local(sys.argv[1]),local(sys.argv[2]),{k:search(d) for k,d in originals().items()})
