"""Measure the whole-body consequence of receiver shoulder keys."""
from lab import *
import math
EARLIER=BASE/'anglecapture/run-mocat580'
def body(root,k):
    item=next(p for p in read(root/'verified.json') if p['label']==k)
    file=root/(k+'.world.json')
    assert sha(file)==item['world'] and sha(root/(k+'.directorpack'))==item['copy']
    return item,read(file)['frames']
def measure(target,k):
    base,old=body(EARLIER,k)
    current,new=body(target,k)
    record=read(local(current['audit'])/(k+'.json'))
    assert record['source']==base['copy'] and record['copy']==current['copy']
    documentA=document(target/(k+'.directorpack'))
    cue,=documentA['handoffs']
    actor=lambda f,role:next(a for a in f['actors'] if a['id']==cue[role])
    delta=[]
    for t,(u,v) in enumerate(zip(old,new,strict=True)):
        assert actor(u,'giver')==actor(v,'giver')
        if t not in record['changed']:assert u==v
        bones={}
        for a,b in zip(actor(u,'receiver')['joints'],actor(v,'receiver')['joints'],strict=True):
            assert (a['name'],a['source'])==(b['name'],b['source'])
            shift=1000*math.dist([a['position'][c] for c in 'xyz'],[b['position'][c] for c in 'xyz'])
            q,r=[[x['rotation'][c] for c in 'xyzw'] for x in (a,b)]
            q,r=[[z/math.hypot(*w) for z in w] for w in (q,r)]
            rotation=4*math.degrees(math.asin(.5*min(math.dist(q,r),math.dist(q,[-x for x in r]))))
            bones[a['name']]=dict(shiftMm=shift,turnDeg=rotation)
        delta.append(dict(tick=t,bones=bones))
    extrema={}
    for name in delta[0]['bones']:
        def peak(field):
            amount,tick=max((row['bones'][name][field],row['tick']) for row in delta)
            return dict(value=amount,tick=tick)
        extrema[name]=dict(shiftMm=peak('shiftMm'),turnDeg=peak('turnDeg'))
    return dict(source=base['copy'],copy=current['copy'],giverIdentical=True,peaks=extrema,rows=delta)
if __name__=='__main__':
    job=fresh('body')
    for k in REFERENCE:write(job/(k+'.json'),measure(local(sys.argv[1]),k))
