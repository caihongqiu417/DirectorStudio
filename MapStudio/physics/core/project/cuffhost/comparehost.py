"""Measure EX3 against the authored original and its prior EX3 control."""
import sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent.parent))
from swivel.checkpose import decode,bind,run_checks,layout,need,json

def intervention(stamp,original,edited):
    cue,_,_=layout(original)
    layout(edited)
    before,after=[json.loads(json.dumps(doc)) for doc in [original,edited]]
    old=before['handoffs'][0].pop('holdTrack','')
    track=decode(after['handoffs'][0].pop('holdTrack'),'EX3','cine/clavicle@1')
    need(before==after and track['link']==before['handoffs'][0],'Unexpected edit')
    if not old:
        need(stamp['copy']==track['source'] and stamp['files']['world.json']==track['world'] and
            stamp['files']['states.json']==track['states'],'Wrong original')
        return track
    prior=decode(old,'EX3','cine/clavicle@1')
    need(stamp['copy']==track['residual']['copy'],'Wrong EX3 control')
    keys=[]
    for a,b in zip(prior['keys'],track['keys'],strict=True):
        if a==b:continue
        x,y=a['give'],b['give']
        need(b['tick']>cue['frame'] and x['active'] and y['lift'] and
            all(a[k]==b[k] for k in a if k!='give') and
            all(v==y[k] for k,v in x.items() if k not in ['nextAq','nextBq']),'Changed held hand')
        y['a'],y['b'],y['c']=x['nextA'],x['nextB'],x['nextC']
        b['take']={'active':False}
        keys.append(b)
    need(keys,'Empty change')
    track['keys']=keys
    track['plan']=track['residual']['axis']
    return track

if __name__=='__main__':
    bind(run_checks,intervention=intervention)(*[Path(s).resolve(strict=True) for s in sys.argv[1:]])
