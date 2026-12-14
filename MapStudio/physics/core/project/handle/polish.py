from route import *
def finer(d):
    cue,=d['handoffs']
    t=cue['frame']
    r=min(round(.19*d['fps']),cue['approach']//2,(cue['carryEnd']-1-t)//2)
    ticks=list(range(t-cue['approach'],cue['carryEnd']))
    tests=[dict(tag='raw',keys=[],ticks=ticks)]
    a,b=axes(d)
    for theta,angle in [(180,25),(185,30),(190,25),(195,30),(195,25),(200,25)]:
        axis=np.cos(np.deg2rad(theta))*a+np.sin(np.deg2rad(theta))*b
        for strength,twist in [(17,0),(23,0),(15,6)]:
            incoming=dict(cue,frame=t-r,giverHand=cue['receiverHand'],id=cue['id']+'receive')
            outgoing=dict(cue,frame=t+r,id=cue['id']+'give')
            offsets={'Shoulder':[0,-strength,0]}
            if twist:offsets['Hand']=[0,0,twist]
            receiver=pose(incoming,d['fps'],offsets,r)
            giver=pose(outgoing,d['fps'],{'Shoulder':[0,12,0]},r)
            tests.append(dict(tag=f'arc_{theta}_{angle}_{strength}',keys=[giver],
                other=[receiver],balance=True,axis=point(axis),angle=angle,ticks=ticks))
    return tests
if __name__=='__main__':
    solve(local(sys.argv[1]),local(sys.argv[2]),{k:finer(d) for k,d in originals().items()})
