"""Endpoint lower bounds for source action blends, with the handoff held intact."""
from diagnose import np, arm, read_pair, Path, sys, need, norm, vector


def bounds(track,start,end,budget_mm):
    need(0<=start<end<len(track) and budget_mm>0,'invalid interval')
    distance = float(norm(track[end]-track[start]))
    steps = norm(np.diff(track[start:end+1],axis=0))
    return dict(chordMm=distance,pathMm=float(steps.sum()),minPeakMm=distance/(end-start),
                observedPeakMm=float(steps.max()),minIntervals=int(np.ceil(distance/budget_mm)))


if __name__=='__main__':
    root = Path(sys.argv[1]).resolve(strict=True)
    budget = float(sys.argv[2]) if len(sys.argv)>2 else 60.
    doc,rigs,states,_,_,_ = read_pair(root,'0')
    cue, = doc['handoffs']
    giver, = [a for a in doc['actors'] if a['id']==cue['giver']]
    for action in giver['actions'][1:]:
        lo = action['start']
        hi = lo+action['blend']
        if not (lo<hi<cue['frame']-cue['approach']):
            continue
        for label,rig,rows in zip(['source','trial','fade'],rigs,states):
            wrist = arm(rig,cue,'giver')[2][0]
            prop = np.array([vector(row['row']['position']) for row in rows])*1000.
            for name,points in [('wrist',wrist),('prop',prop)]:
                print(label,name,lo,hi,bounds(points,lo,hi,budget))
