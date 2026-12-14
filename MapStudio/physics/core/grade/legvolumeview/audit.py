"""Independent complete rehearsal replay and per-tetrahedron volume check."""
import argparse
import json
import sys
import subprocess
import hashlib
import tempfile
import gzip
from pathlib import Path

here=Path(__file__).resolve().parent
sys.path.insert(0,str(here.parent/'loadpulseview'))
from probe import read,archive,sha,need,poses,GLB,rotation,check_box,np,Skin

PARTS=[s+b for s in ('Left','Right')for b in ('Thigh','Shin')]


def signed_close(a,b):
    return max(abs(a.get(k,0)-b.get(k,0))for k in set(a)|set(b))if a or b else 0.


def stats(records,hz,a,b):
    seg=[r for r in records if a<=r['t']<=b]
    peak=max(seg,key=lambda r:r['cc'])
    worst=min(seg,key=lambda r:r['gapMM'])
    return dict(start=a,end=b,peak=peak['t'],cc=peak['cc'],depth=-worst['gapMM'],deepest=worst['t'],
                bone=worst['bone'],sumCCSeconds=sum(r['cc']for r in seg)/hz,
                steps=sum(r['cc']>1.e-8 for r in seg),impulseNs=sum(r['ns']for r in seg),
                noVolumeNs=sum(r['ns']for r in seg if r['cc']<=1.e-8))


def scan(take,audit,reference,out):
    project=read(take)
    rows=archive(audit/'rows.json.gz')
    bounds=read(audit/'bounds.json')
    review=read(audit/'summary.json')
    expected=read(reference)
    n=len(project['frames'])
    cmd=['node','--v8-pool-size=1',here.parent/'loadpulseview'/'witness.mjs',take,'0',str(n-1)]
    data=json.loads(subprocess.check_output(cmd))
    fps,hz=data['fps'],data['hz']
    count=(n-1)*hz//fps+1
    need(count==len(rows)==len(expected['samples'])==len(data['samples'])and expected['audited'],
         '需要完整审核和全部可见子步')
    need(bounds['complete'] and not bounds['visibleMismatch']and not review['quick'],'实际箱面未核对')
    for k in ('fps','hz','source','proof'):
        need(data[k]==review[k]==expected[k],'工程、证明或时间不一致')
    for k in ('source','proof'):need(data[k]==bounds[k],'箱体摘要不同')
    entry,=[r for r in read(take.parent/'report.json')['records']if r['name']==take.name.removesuffix('.take.json')]
    need(data['source']==entry['token']and data['proof']==entry['proof']and data['trajectory']==entry['steps'],
         '工程轨迹不一致')
    skin=Skin(data)
    box=GLB(data['box'])
    need(data['actorAsset']==review['actorAsset']and hashlib.sha256(box.raw).hexdigest()==bounds['glb'],
         '演员或箱面摘要不同')
    body,=[b for b in project['systems']['rigid']['bodies']if b['id']==project['metadata']['port']['extras']['crate']]
    half=check_box(box,body['shape']['size'])
    indices,faces={},{}
    for key in PARTS:
        f=skin.faces[skin.by_group[key]]
        idx=np.unique(f)
        faces[key]=np.searchsorted(idx,f).tolist()
        indices[key]=idx
        fingerprint=hashlib.sha256((skin.local[idx]*1000).tobytes()+f.tobytes()).hexdigest()
        need(fingerprint==expected['geometry'][key]['mesh'],'腿部三角面摘要不符')
    frames=[]
    for i,(sample,v,j,rig) in enumerate(poses(data)):
        t=sample['time'];r=rows[i]
        need(t==r['timeFrame']==expected['samples'][i]['t']==i*fps/hz,'实际时间不符')
        impulses={}
        for h in sample['contacts']:
            k=h['joint']
            impulses[k]=impulses.get(k,0)+h['impulse']
        need(signed_close(impulses,r['impulse'])<1e-6,'受力记录不同')
        rot=rotation(sample['box']['rotation'])
        inside={}
        for k,idx in indices.items():
            local=(v[idx]-sample['box']['position'])@rot
            if np.all(local.min(0)<half)and np.all(local.max(0)>-half):
                inside[k]=(local*1000).tolist()
        frames.append(inside)
    payload=dict(faces=faces,half=(half*1000).tolist(),frames=frames)
    result=json.loads(subprocess.check_output(['node','--v8-pool-size=1',here/'solid.mjs'],
        input=json.dumps(payload,separators=(',',':'),allow_nan=False).encode()))
    need(len(result)==count,'体积采样缺失')
    for i,(r,old,q)in enumerate(zip(result,expected['samples'],rows)):
        e=max(abs(r['cc']-old['cc']),signed_close(r['single'],old['parts']),signed_close(r['common'],old['cuts']))
        need(e<.001,f'占积与对照差异超限 F{old["t"]} 差 {e} cm³')
        r.update(t=old['t'],error=e,gapMM=q['gapMM'],bone=q['bone'],ns=sum(q['impulse'].values()),
                 other={k:f for k,f in q['impulse'].items()if k not in PARTS and f>0},
                 rightCC=r['single']['RightShin']+r['single']['RightThigh']-r['common'].get('RightThigh+RightShin',0.),
                 leftCC=r['single']['LeftShin']+r['single']['LeftThigh']-r['common'].get('LeftThigh+LeftShin',0.))
    target=Path(tempfile.mkdtemp(prefix='audit-',dir=out))
    with gzip.open(target/'rows.json.gz','xt')as f:json.dump(result,f,separators=(',',':'),allow_nan=False)
    summary=dict(run=take.parent.name,audit=audit.name,volume=reference.name,source=data['source'],
        proof=data['proof'],trajectory=data['trajectory'],actorAsset=data['actorAsset'],golden=sha(reference),
        rows=sha(target/'rows.json.gz'),fps=fps,hz=hz,count=count,error=max(r['error']for r in result),
        windows=[stats(result,hz,a,b)for a,b in [(0,n-1),(123,134),(147,154),(174,185)]],
        marks=[result[round(t*hz/fps)]for t in (129.5,130,150.375,185)])
    with (target/'summary.json').open('x',encoding='utf8') as f:json.dump(summary,f,indent=2,allow_nan=False)
    print(target,flush=True)
    print(summary['error'],summary['windows'][0],flush=True)


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    for k in ('take','audit','reference','out'):p.add_argument(k,type=Path)
    a=p.parse_args()
    a.out.mkdir(exist_ok=True,parents=True)
    scan(a.take,a.audit,a.reference,a.out)
