"""Check captures and reject an incomplete set of adjacent finger keys."""
from probe import reader,adapt,validate,NEIGHBOURS,PAIR,targets
from pathlib import Path
import sys,hashlib
from copy import deepcopy


def check(job,group='glovefit'):
    receipt=reader.read(job/'receipt.json')
    build=reader.read(job/'build.json')
    for name,sig in receipt['files'].items():
        reader.require(Path(name).name==name and reader.sha(job/name)==sig,'Stale capture '+name)
    expected=adapt((reader.HERE/'FingerProbe.cs').read_text('utf8'))
    sig=hashlib.sha256(expected.replace('\n','\r\n').encode()).hexdigest()
    reader.require((job/'sources/FingerProbe.cs').read_text('utf8')==expected,'Instrumentation')
    reader.require(build['modules']['FingerProbe.cs'] in [sig,hashlib.sha256(expected.encode()).hexdigest()]
                   and build['modules']['FingerProbe.cs']==reader.sha(job/'sources/FingerProbe.cs'),'Probe changed')
    reader.require(build['originalAssembly']==receipt['assembly']==reader.sha(job/'prior.dll') and
                   build['assembly']==reader.sha(job/'Assembly-CSharp.dll'),'Program mismatch')
    log=(job/'player.log').read_text('utf8',errors='replace')
    reader.require(log.count('WORLD_REVERSE_OK')==2 and log.count('RESTORED_PREVIEW')==2 and
                   'READBACK_COMPLETE' in log and 'NullGfxDevice' in log,'Incomplete playback')
    folder=targets(receipt['source'],group)
    for k in ['0','1']:
        plan=reader.read(job/(k+'.target.json'))
        reader.require(plan['copy']==reader.sha(job/(k+'.directorpack')) and reader.sha(job/(k+'.target.json'))==
                       reader.read(folder/(k+'.plan.json'))['target']==reader.sha(folder/(k+'.target.json')),'Target changed')
        validate(plan)
        before=reader.read(reader.REFERENCE/(k+'.states.json'))['states']
        after=reader.read(job/(k+'.states.json'))['states']
        changes={0:0,3:0,6:0,9:0}
        for tick,(a,b,f) in enumerate(zip(before,after,plan['frames'],strict=True)):
            reader.require(f['tick']==a['row']['tick']==b['row']['tick']==tick,'Out of order')
            changes[len(f['joints'])]+=1
            reader.require(all(a[field]==b[field] for field in ['row','arm','elbows','shoulders','give','take']),
                           'Non-target pose changed')
            if not f['joints']:reader.require(a==b,'Release motion changed')
        print(k,len(after),changes)
    for ids in [list(PAIR),list(NEIGHBOURS),list(PAIR|NEIGHBOURS)]:
        trial=dict(schema='cine/finger-target@1',frames=[dict(tick=0,joints=[dict(id=i) for i in ids])])
        validate(trial)
        for wrong in [ids[:-1],ids[1:]+[ids[1]],ids[:-1]+['2.1'],ids+['5.0']]:
            broken=deepcopy(trial)
            broken['frames'][0]['joints']=[dict(id=i) for i in wrong]
            try:validate(broken)
            except ValueError:pass
            else:raise ValueError('Unrecognized group passed')


if __name__=='__main__':
    check(reader.local(reader.BASE/'glovehost',sys.argv[1]),*sys.argv[2:])
