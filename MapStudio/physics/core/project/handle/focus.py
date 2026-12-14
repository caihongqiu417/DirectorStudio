from balance import *

def focus(d,k,scan):
    cue,=d['handoffs']
    ticks=list(range(max(cue['carryStart'],cue['frame']-cue['approach']),cue['carryEnd']))
    records=scores(scan,k,d)
    physical={x['tag']:x for x in read(scan/(k+'.plan.json'))['trials']}
    def loss(key):
        r=records[key]
        return r['peak']+.4*r['shift']+.3*r['elbow']+.5*r['relative']+.8*r['world']+2*r['releaseDeg']
    choices=[dict(tag='raw',keys=[],ticks=ticks)]
    best=[physical[k] for k in sorted(records,key=loss) if k!='raw'][:4]
    for item in best:choices.append(dict(item,ticks=ticks))
    a,b=axes(d)
    c=best[0]
    axis=vec(c['axis'])
    phi=np.arctan2(np.dot(axis,b),np.dot(axis,a))
    for angle in (c['angle']*.8,c['angle']):
        for delta in [-25,-12.5,12.5,25]:
            theta=phi+np.deg2rad(delta)
            axis=np.cos(theta)*a+np.sin(theta)*b
            choices.append(dict(tag=f'local_{angle}_{delta}',keys=[],balance=True,axis=point(axis),angle=angle,ticks=ticks))
    return choices

def long_scores(out,k,d):
    rows=samples(out/(k+'.steps.jsonl'))
    short=scores(out,k,d)
    cue,=d['handoffs']
    result={}
    for key,group in rows.items():
        owner=lambda state:next(h for h in state['row']['hands'] if h['actor']==cue['giver'] and h['hand']==cue['giverHand'])
        receiver=lambda state:next(h for h in state['row']['hands'] if h['actor']==cue['receiver'] and h['hand']==cue['receiverHand'])
        A=[owner(x) for x in group.values()]
        B=[receiver(x) for x in group.values()]
        dist=min(mm(a['palm'],b['palm']) for a,b in zip(A,B))
        peak=lambda a:max(s['bend'] for s in a)
        ticks=list(group)
        turn=lambda a,f:max(deg(u[f],v[f]) for i,(u,v) in enumerate(zip(a,a[1:])) if ticks[i]+1==ticks[i+1])
        drift=max(mm(x['row']['position'],rows['raw'][t]['row']['position']) for t,x in group.items())
        last=cue['carryEnd']-1
        old,new=rows['raw'][last]['row'],group[last]['row']
        step=max(mm(x['arm']['elbow'],group[t-1]['arm']['elbow']) for t,x in group.items() if t-1 in group)
        result[key]=dict(**short[key],maxBend=peak(A),maxWorld=turn(A,'rotation'),maxRelative=turn(A,'relative'),
            maxElbow=step,otherBend=peak(B),otherTurn=turn(B,'relative'),closest=dist,
            maximumShift=drift,finalMm=mm(old['position'],new['position']),finalDeg=deg(old['rotation'],new['rotation']))
    return result
def rating(r):
    return .45*r['peak']+.35*r['maxBend']+r['maxRelative']+r['maxWorld']+.18*r['maximumShift']+.12*r['maxElbow']+r['otherTurn']+.25*r['otherBend']
def rank(out):
    scores={}
    for k,d in originals().items():
        candidates=long_scores(out,k,d)
        order=sorted(candidates,key=lambda key:rating(candidates[key]))
        scores[k]={key:candidates[key] for key in order}
        fields='bend peak maxBend maxWorld maxRelative maxElbow otherBend otherTurn closest maximumShift finalMm finalDeg'.split()
        print(k,*fields)
        for key in order:print(key,*[round(float(candidates[key][f]),3) for f in fields])
    return scores
if __name__=='__main__':
    if len(sys.argv)==2:rank(local(sys.argv[1]))
    else:
        plans={k:focus(d,k,local(sys.argv[2])) for k,d in originals().items()}
        out=run(local(sys.argv[1]),plans,'focus')
        write(out/'scores.json',rank(out))
