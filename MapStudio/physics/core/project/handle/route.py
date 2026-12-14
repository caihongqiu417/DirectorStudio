"""Combine measured approach and withdrawal shoulders. Both controls fade to zero by release."""
from reach import *

def route(d,k,source):
    trials=read(source/(k+'.plan.json'))['trials']
    stats=read(source/'clearance.json')[k]
    cue,=d['handoffs']
    t=cue['frame']
    r=min(round(.19*d['fps']),cue['approach']//2,(cue['carryEnd']-1-t)//2)
    ticks=list(range(t-cue['approach'],cue['carryEnd']))
    directions=sorted({p['tag'].split('_')[0] for p in trials if p['tag']!='raw'})
    tests=[dict(tag='raw',keys=[],ticks=ticks)]
    for direction in directions:
        offered=[p for p in trials if p['tag'].startswith(direction+'_') and p.get('other')]
        def rate(p):
            s=stats[p['tag']]
            return min(s['incoming'],16)-.05*s['otherBend']-.15*s['otherTurn']
        choice=max(offered,key=rate)
        for joint,rot in [('Shoulder',[0,15,0]),('Shoulder',[0,0,15]),('Shoulder',[0,18,8]),('UpperArm',[0,15,0])]:
            moved=dict(cue,frame=t+r,id=cue['id']+'give')
            key=pose(moved,d['fps'],{joint:rot},r)
            tests.append(dict(choice,ticks=ticks,tag=choice['tag']+'_'+joint+str(rot[1])+'_'+str(rot[2]),keys=[key]))
    return tests

def solve(machine,module,plans):
    with control(machine,module):out=run(machine,plans,'route')
    write(out/'control.json',read(module/'binding.json'))
    evaluate(out)
    write(out/'scores.json',rank(out))
if __name__=='__main__':
    plans={k:route(d,k,local(sys.argv[3])) for k,d in originals().items()}
    solve(local(sys.argv[1]),local(sys.argv[2]),plans)
