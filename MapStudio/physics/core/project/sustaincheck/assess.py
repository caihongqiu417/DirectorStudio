"""Separate a driven box, a physically retarded proxy, and a retimed actor."""
from hashlib import sha256
import gzip
import json
from pathlib import Path
from sample import require, prior, js, save, audit
from windows import measures, joint_windows
import numpy as np
from phase import phase_metrics


def retrieve(directory,name):
    file=directory/(name+'.json')
    return json.loads(file.read_bytes() if file.exists() else gzip.decompress(file.with_suffix('.json.gz').read_bytes()))


def effect(control,cells,windows,hz,fps):
    on,off=control['contact'],control['free']
    require(len(on)==len(off) and not any(v['forces'] for v in off),'关闭接触的对照不完整')
    def centres(steps):
        return np.array([v['box'][::2] for v in steps])*1000
    p,q=centres(on),centres(off)
    diff=p-q
    first=min((v['index'] for v in cells),default=len(on))
    before=np.linalg.norm(diff[:first],axis=1).max()
    require(before<.01,'受力前对照箱已经偏离')
    force=sum((np.asarray(f['vector']) for s in on for f in s['forces'].values()),np.zeros(3))
    result=dict(observedTravelXZMM=(p[-1]-p[0]).tolist(),freeTravelXZMM=(q[-1]-q[0]).tolist(),
                deltaXZMM=diff[-1].tolist(),deltaMM=np.linalg.norm(diff[-1]),
                peakDeltaMM=np.linalg.norm(diff,axis=1).max(),beforeMM=before,normalImpulse=force.tolist())
    for cell in cells:
        i,j=cell['index'],cell['joint']
        point=on[i]['forces'][j]
        require(abs(point['sum']-cell['impulse'])<1.e-5,'对照冲量与蒙皮证据不符')
        force=np.array(point['vector'])
        gap=np.asarray(off[i]['proxies'][j])-on[i]['proxies'][j]
        cell.update(normalImpulse=force.tolist(),boxDeltaMM=np.linalg.norm(diff[i]),
                    proxyDeltaMM=1000*np.linalg.norm(gap),
                    resistanceMM=1000*float(gap@force)/max(1.e-12,np.linalg.norm(force)))
    result['byJoint']={}
    for j in windows['byJoint']:
        subset=[c for c in cells if c['joint']==j]
        weight=[c['impulse'] for c in subset]
        result['byJoint'][j]=dict(
            weightedResistanceMM=np.average([c['resistanceMM'] for c in subset],weights=weight),
            peakResistanceMM=max(c['resistanceMM'] for c in subset),
            largestAnchorMM=max(c['anchorMM'] for c in subset),
            weightedAnchorMM=np.average([c['anchorMM'] for c in subset],weights=weight))
    for key in ('loaded','backed'):
        span=windows['all'][key]['longest']
        if span:
            i,k=span
            result[key]=dict(firstEnd=(i*fps/hz),lastEnd=k*fps/hz,
                             extraXZMM=(diff[k]-diff[i-1]).tolist(),extraMM=np.linalg.norm(diff[k]-diff[i-1]))
    return result


def pace(current,other,window,hz,fps):
    # Compare path speed in exactly the same elapsed time. This is an authored
    # bone metric, not the GLB surface interpolation used in the contact audit.
    result={}
    if not window:
        return result
    begin,end=window
    ratio=hz//fps
    if end>(len(other)-1)*ratio:
        return None
    for joint in ('Pelvis','LeftShin','RightShin','LeftFoot','RightFoot'):
        def trajectory(stream):
            return np.asarray([f['joints'][joint] for f in stream])
        p,q=trajectory(current),trajectory(other)
        def speed(x):
            lengths=np.linalg.norm(np.diff(x[:,[0,2]],axis=0),axis=1)
            return float(np.repeat(lengths,ratio)[begin-1:end].mean()*fps)
        new,base=speed(p),speed(q)
        result[joint]=dict(baseMps=base,newMps=new,ratio=new/base if base>1.e-5 else None,
                           finalMM=np.linalg.norm((p[-1]-q[-1])*1000),
                           peakShiftMM=np.linalg.norm((p[:len(q)]-q[:len(p)])*1000,axis=1).max())
    return result


def assess(directory,take,proof,baseline=None):
    report,rows,events,control=(retrieve(directory,k) for k in ('summary','rows','events','control'))
    require(report['source']==control['source']==sha256(take.read_bytes()).hexdigest() and
            report['proof']==sha256(proof.read_bytes()).hexdigest(),'请使用与独立采样相符的紧凑 JSON')
    audit(directory,report,rows,events)
    fps,hz=report['fps'],report['hz']
    windows,cells=measures(rows,events,hz,fps,control['mass'],control['gravity'])
    result={k:report[k] for k in ('source','proof','id','boxId','actorAsset','fps','hz')}
    result.update(samples=len(rows),windows=windows,effect=effect(control,cells,windows,hz,fps))
    if baseline:
        baseproof=baseline.with_name(baseline.name.removesuffix('.take.json')+'.json')
        b=js(prior/'probe.mjs',baseline,baseproof)
        original=json.loads(baseline.read_bytes())
        version=json.loads(take.read_bytes())
        phase=version['metadata'].get('sustain',{}).get('phase')
        require(original['systems']==version['systems'] and all(b[k]==report[k] for k in ('id','boxId','hz','fps'))
                and (phase or len(b['frames'])==report['frames']['samples']),'未变速对照的场景、角色或时基不同')
        current=json.loads(proof.read_bytes())['frames']
        result['baseline']=dict(source=b['source'],proof=b['proof'])
        for key in ('loaded','backed'):
            result['baseline'][key]=pace(current,b['frames'],windows['all'][key]['longest'],hz,fps)
        if phase:
            save(directory,'timing',phase_metrics(current,b['frames'],phase,windows,hz,fps))
    save(directory,'cells',cells)
    save(directory,'sustain',result)
    save(directory,'strict',joint_windows(cells,rows,hz,fps,windows['cutoffNs']))
    print(json.dumps(dict(longest={k:r['longestMS'] for k,r in windows['all'].items()},
                          peak=report['sampled']['closest'],deltaMM=result['effect']['deltaMM'],
                          separations=report['impulses']['directSeparatedSteps'])))


if __name__=='__main__':
    import argparse
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('directory',type=Path)
    p.add_argument('take',type=Path)
    p.add_argument('--baseline',type=Path)
    a=p.parse_args()
    assess(a.directory,a.take,a.take.with_name(a.take.name.removesuffix('.take.json')+'.json'),a.baseline)
