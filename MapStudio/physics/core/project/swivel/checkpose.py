"""Measure against the authored original and the preceding EX1 take separately."""
import json,sys,tempfile,subprocess,math
from hashlib import sha256
from pathlib import Path
from types import FunctionType
here=Path(__file__).resolve().parent
sys.path.insert(0,str(here.parent/'exchangecheck'))
import run,compare,film
from scan import sample,layout,read,save,need,sha
from delta import delta

def decode(text,tag,kind):
    prefix,token,data=text.split('.',2)
    need(prefix==tag and sha256(data.encode()).hexdigest()==token,'Track digest')
    body=json.loads(data)
    need(body['schema']==kind,'Wrong schema')
    return body

def intervention(stamp,original,edited):
    cue,_,_=layout(original)
    layout(edited)
    before,after=[json.loads(json.dumps(doc)) for doc in [original,edited]]
    old=before['handoffs'][0].pop('holdTrack','')
    track=decode(after['handoffs'][0].pop('holdTrack'),'EX2','cine/swivel@1')
    need(before==after and track['link']==before['handoffs'][0],'Outside track changed')
    if old:
        base=decode(old,'EX1','cine/exchange@1')
        need(stamp['copy']==track['parent'] and stamp['files']['world.json']==track['parentWorld'] and
            base['source']==track['source'] and base['plan']==track['parentPlan'],'Wrong previous take')
        prior={k['tick']:k for k in base['keys']}
    else:
        need(stamp['copy']==track['source'] and stamp['files']['world.json']==track['world'] and
            stamp['files']['states.json']==track['states'],'Wrong control')
        prior={}
    keys=track['keys']
    ticks=[k['tick'] for k in keys]
    need(ticks and ticks==sorted(set(ticks)) and set(prior)<=set(ticks) and
        all(type(t) is int and cue['carryStart']<=t<before['duration'] and
            (cue['carryEnd']<0 or t<cue['carryEnd']) for t in ticks),'Invalid range')
    pivots=[]
    for k in keys:
        t=k['tick']
        arm=k['give']
        if t==cue['frame']:
            need(not k['take']['active'] and arm['active'] and arm['c']==arm['nextC'],'Wrist moved at transfer')
        if not old:continue
        if 'radians' not in arm:
            need(k==prior[t],'Changes outside pivot range')
            continue
        need(0<abs(arm['radians'])<=math.pi and arm['active'],'Unsigned pole')
        if t in prior:
            base=prior[t]
            need(all(base[field]==k[field] for field in ('take','prop','owner','rotation','scale')),'Prop or receiver changed')
            if base['give']['active']:
                ref=base['give']
                need(all(ref[q]==arm[q] for q in ('a','b','c','qa','qb','qc','nextC')),'Wrist target or input changed')
                arm['b'],arm['c']=ref['nextB'],ref['nextC']
        else:need(not k['take']['active'],'Unexpected receiver')
        need(arm['c']==arm['nextC'],'Wrist translation is not a swivel')
        k['take']={'active':False}
        pivots.append(k)
    if old:
        need(bool(pivots),'Empty edit')
        track['keys']=pivots
    return track

def bind(f,**kw):
    need(set(kw)<=set(f.__code__.co_names),'Review interface changed')
    return FunctionType(f.__code__,dict(f.__globals__,**kw),f.__name__,f.__defaults__,f.__closure__)

def run_checks(job,out,original,parent,baseline,previous):
    keys=[str(i) for i,_ in enumerate(read(job/'receipt.json'))]
    compare_pair=bind(compare.compare,intervention=intervention)
    process=bind(run.process,compare=compare_pair)
    folder=process(job,out,keys,control=(original,baseline))
    index=read(folder/'series.json')
    measured=folder/index['report']
    results={}
    for k in keys:
        a,b=sample(parent,k),sample(job,k)
        need(read(previous/(k+'.json'))['receipt']==a[0],'Mismatched previous metrics')
        paired=compare_pair(a,b)
        mesh=delta(parent,job,k,a,b,paired)
        checks={name:paired[name] for name in ['unexpectedHands','ownerChanged','propChanged']}
        peak=paired['peak']
        print(k,'previous control',checks,peak,'inactive',mesh['maxInactiveMm'],flush=True)
        need(not any(checks.values()) and max(v['value'] for v in peak.values())<.001 and
            mesh['maxInactiveMm']<.001,'Changed hand, scene object or elbow target')
        for label,value in [('compare',paired),('delta',mesh)]:
            save(folder/(k+'.parent.'+label+'.json'),value)
        results[k]={s:sha(folder/(k+'.parent.'+s+'.json')) for s in ('compare','delta')}
    record=bind(film.record,compare=compare_pair)
    reels={}
    for label,control,ref in [('parent',parent,previous),('source',original,baseline)]:
        dest=Path(tempfile.mkdtemp(prefix=label+'-',dir=folder))
        print(dest,flush=True)
        env=film.compile_view(dest)
        captures=[record(control,ref,job,measured,k,dest,env,None,None) for k in keys]
        save(dest/'film.json',captures)
        subprocess.run(['node','--v8-pool-size=1',run.here/'check.mjs',dest],check=True)
        reels[label]=dict(folder=dest.name,hash=sha(dest/'film.json'))
    save(folder/'approval.json',dict(series=sha(folder/'series.json'),checks=results,reels=reels))
    print(folder,flush=True)

if __name__=='__main__':
    run_checks(*[Path(s).resolve(strict=True) for s in sys.argv[1:]])
