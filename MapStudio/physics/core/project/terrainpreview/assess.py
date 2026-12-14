"""Screen unapproved positions against whole triangles without creating a project."""
from pathlib import Path
import sys, json

PROJECT=Path(__file__).resolve().parents[1]
sys.path[:0]=[str(PROJECT/'terrain'),str(PROJECT/'boxcheck')]
from verify import Model, Shot, sha, require, read, np, Rotation
from audit import analyse_frame


def trial(folder,p,reference,*,motion=False):
    i=p['i']
    def model(key,kind):
        class Resource:
            def read(self,name):
                require(name=='Models/'+p[kind]+'.glb','Unexpected attachment')
                return (folder/(str(i)+'-'+key+'.glb')).read_bytes()
        return Model(Resource(),dict(id=key,asset='glb:'+p[kind]))
    body=model('actor','rig')
    box=model('box','box')
    names=p['names']
    faces=body.faces.astype(int)
    labels=body.joints[faces]
    require((labels==labels[:,:1]).all(),'Mixed weights not supported')
    ids,groups=np.unique(labels[:,0],return_inverse=True)
    regions=[names[k] for k in ids]
    positions=body.skin(p)
    pos=np.array([r['position'] for r in p['poses']])
    rotations=Rotation.from_quat([r['rotation'] for r in p['poses']]).as_matrix()
    world=box.v @ rotations.transpose(0,2,1)+pos[:,None,:]
    if motion:
        return positions,faces,world,box.faces.astype(int)
    joints=np.asarray(p['joints']).reshape(p['duration'],-1,3)
    checked={}
    if i==0:
        for key,expected in [(p['actor'],positions),(p['crate'],world)]:
            actual=reference.models[key].actual
            err=float(np.max(np.linalg.norm(actual-expected,axis=-1))*1000)
            require(err<.01, 'Reference mismatch')
            checked[key]=err
    rows=[analyse_frame(t,a,b,faces,box.faces.astype(int),p['dims'],groups,regions,joints[t],names)
          for t,(a,b) in enumerate(zip(positions,world,strict=True))]
    require(not any(r['crossingDisagreement'] for r in rows),'Box and raw triangles disagree')
    result=dict(mode='control' if i==0 else 'preview',mm=p['mm'],source=p['digest'],hz=p['hz'],
                calibratedMM=checked,closest=min((r['nearest'] for r in rows),key=lambda r:r['gapMM']),
                horizontalMM=np.linalg.norm((pos[-1]-pos[0])[[0,2]])*1000,
                overlap=[r['tick'] for r in rows if r['rawChords']])
    with (folder/(str(i)+'-faces.json')).open('x',encoding='utf8') as f:
        json.dump(rows,f,allow_nan=False)
    print(p['mm'],result['closest']['tick'],result['closest']['gapMM'],result['horizontalMM'],result['overlap'],checked,flush=True)
    return result


if __name__=='__main__':
    folder=Path(sys.argv[1])
    control=Shot(Path(sys.argv[2]),'4-after')
    poses=read(folder/'poses.json')
    control.verify()
    row=next(r for r in read(Path(sys.argv[2]).parent/read(Path(sys.argv[2])/'run.json')['build']/'report.json')
             if r['label']==control.label)
    require(row['digest']==poses[0]['digest'] and poses[0]['i']==0,'Unexpected control shot')
    require(len(poses)>1 and all(p['hz']==poses[0]['hz'] for p in poses),'Need matching simulation rates')
    rows=[trial(folder,p,control) for p in poses]
    with (folder/'checks.json').open('x',encoding='utf8') as f:
        json.dump(dict(input=sha(folder/'poses.json'),rows=rows),f,indent=2,allow_nan=False)
