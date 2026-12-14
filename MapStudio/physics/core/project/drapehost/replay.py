"""Check the independent player against the actual calibrated body and the simulated cloth."""
import hashlib,sys,tempfile
from pathlib import Path
import numpy as np
HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent))
from recouplehost import replay as stage
from recouplehost.replay import BASE,sha,read,write,need,verify,local,fixtures
sys.path.insert(0,str(HERE.parents[1]/'grade/drape'))
from audit import compile_probe,faces,measure
AREA=BASE/'drapehost'


def check(job):
    run=read(job/'run.json')
    build=local(AREA,run['build'])
    meta=read(job/'build.json')
    need(sha(job/'Assembly-CSharp.dll')==meta['assembly'] and sha(job/'prior.dll')==meta['originalAssembly'],'Private host changed')
    need(fixtures(build,[])==read(job/'input.json')['jobs'],'Take changed')
    log=(job/'player.log').read_text('utf8',errors='replace')
    need('NullGfxDevice' in log and 'READBACK_COMPLETE' in log,'Incomplete run')
    records=read(build/'report.json')
    need(len(records)==len(run['reports']) and len(records)%2==0,'Incomplete pairs')
    stats=verify.verify(job)
    with tempfile.TemporaryDirectory(dir=job) as tmp:
        dest=Path(tmp)
        env=compile_probe(dest)
        for i,(record,info) in enumerate(zip(records,stats,strict=True)):
            shot=verify.Shot(job,record['label'])
            label=str(i//2)+('-after' if i%2 else '-before')
            need(info['label']==shot.label==label,'Order')
            actor=shot.models[shot.plan['actor']]
            key=record['item']
            panel=shot.models[key]
            need(shot.surfaces[key]=='cloth','Panel')
            need(hashlib.sha256(actor.actual.astype('<f4').tobytes()).hexdigest()==record['binary'],'Skin changed')
            need((actor.joints[actor.faces]==actor.joints[actor.faces[:,:1]]).all(),'Mixed faces')
            names=shot.plan['names']
            groups=faces(actor.faces,[names[int(index)] for index in actor.joints[actor.faces[:,0]]])
            sheet=faces(panel.faces,[key]*len(panel.faces))
            m=measure(dest,env,actor.actual,groups,panel.actual,sheet)
            study=local(BASE.parent/'grade/drape',record['study'])
            source=study/('skin.json' if i%2 else 'original.json')
            expected=read(study/'report.json')['versions']['skin' if i%2 else 'original']
            need(sha(source)==expected['proof'] and expected['token']==record['digest'],'Mismatched trial')
            raw=read(source)
            mesh=np.asarray([r['vertices'] for r in raw['rows']])
            error=float(1000*np.linalg.norm(mesh-panel.actual,axis=2).max())
            need(error<.1 and m['intervals']==shot.frames-1,'Cloth error')
            info.update(measured=m,clothErrorMM=error)
            if i%2==0:
                original=shot
            else:
                need(record['proof']==expected['proof'] and record['delta']==expected['delta'],'Edit changed')
                need(not m['flags'] and m['closest']['mm']>0,'Contact unresolved')
                need(shot.models.keys()==original.models.keys(),'Objects changed')
                for name,model in shot.models.items():
                    if name!=key:
                        need(np.array_equal(model.actual,original.models[name].actual),('Unexpected change',name))
                relative=panel.actual.astype(float)-original.models[key].actual-np.array(record['delta'])
                diff=1000*np.linalg.norm(relative,axis=2).max(axis=1)
                need(abs(float(diff.max())-expected['peak'])<.1,'Response changed')
                info.update(peakMM=float(diff.max()),peakFrame=int(diff.argmax()),endMM=float(diff[-1]))
            print(label,shot.frames,error,m['flags'],m['closest']['tick'],m['closest']['mm'],info.get('peakMM'),flush=True)
    if (job/'check.json').is_file():need(read(job/'check.json')==stats,'Audit drift')
    else:write(job/'check.json',stats)


if __name__=='__main__':
    if sys.argv[1]=='verify':check(local(AREA,sys.argv[2]))
    else:
        stage.AREA=AREA
        stage.check=check
        stage.run(local(AREA,sys.argv[1]),local(BASE/'terrain',sys.argv[2]))
