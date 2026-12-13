"""Editable candidate copies, always under one new isolated test directory."""
import json,hashlib,zipfile,math
from sample import create,load,write,document,local,BASE,sys,sha,sample
from dist import solve

def archive(src,doc,target):
    with zipfile.ZipFile(src) as f:files={n:f.read(n) for n in f.namelist()}
    files.pop('package.sha256')
    files['project.director']=json.dumps(doc,ensure_ascii=False,allow_nan=False,separators=(',',':')).encode()
    files['package.sha256']=''.join(hashlib.sha256(b).hexdigest()+'  '+n+'\n' for n,b in files.items()).encode()
    with zipfile.ZipFile(target,'x',compression=zipfile.ZIP_DEFLATED) as f:
        for name,data in files.items():
            f.writestr(zipfile.ZipInfo(name,(2000,1,1,0,0,0)),data,compress_type=zipfile.ZIP_DEFLATED)
    assert document(target)==doc

def ease(doc):
    cue,=doc['handoffs']
    actor=next(a for a in doc['actors'] if a['id']==cue['giver'])
    clip,=actor['actions']
    start,end=clip['start'],doc['duration']-1
    blend=clip['blend']
    active=start+clip['length']
    if not (clip['upperBody'] and clip['region']==0 and not clip['timing'] and
            clip['clip'].startswith('bvh:') and blend>=2 and active<end<active+blend):
        raise ValueError('Needs an isolated upper-body BVH fading across the cut')
    lastPose=max([cue['carryEnd']]+[k['start']+k['fadeIn']+k['hold']+k['fadeOut']-1
        for k in actor['poses'] if k['start']>=cue['carryEnd']])
    first=max(active-blend,lastPose)
    if first>=active-1 or first-start<blend:raise ValueError('No free window')
    terminal=1-(end-active)/blend
    original=dict(clip)
    # Keep the authored blend-in. When a legacy action starts fading, restore
    # only the missing fraction of the weight with one-frame upper-body layers.
    clip['length']=first-start
    for t in range(first+1,end+1):
        f=(t-first)/(end-first)
        intended=1-(1-terminal)*f*f*(3-2*f)
        bottom=max(0,1-(t-first)/blend)
        if intended<bottom:raise ValueError('Insufficient time to ease')
        top=(intended-bottom)/(1-bottom)
        seconds=original['sourceSeconds']+min(t-start,original['length']-1)*original['speed']/doc['fps']
        actor['actions'].append(dict(original,region=2,layerWeight=top,start=t,blend=0,length=1,sourceSeconds=seconds))
    return dict(first=first,end=end,terminal=terminal)

def variants(weights,smooth):
    out=create('plans')
    report=load(BASE/'review09/result.json')
    plans=[]
    for rec in report['clips']:
        index=rec['i']
        original=BASE/'review09'/(str(index)+'-avoid.directorpack')
        assert sha(original)==rec['copy']
        for weight in weights:
            doc=document(original)
            cue,=doc['handoffs']
            assert cue['missOnPurpose']
            if weight is not None:cue['giverGripWeight']=weight
            change=ease(doc) if smooth else None
            name=f'{len(plans):03}.directorpack'
            archive(original,doc,out/name)
            plans.append(dict(clip=index,weight=weight,ease=change,source=rec['copy'],copy=sha(out/name),name=name))
    write(out/'plans.json',plans)
    return out

if __name__=='__main__':
    mode=sys.argv[2]
    values=[float(s) for s in sys.argv[3:]] or [None]
    plan=variants(values,mode=='ease')
    stage=sample(local(sys.argv[1]),sorted(plan.glob('*.directorpack')))
    solve(stage)
