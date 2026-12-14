"""Reconstruct the pre-clearance joints from two passes with different weights."""
from pathlib import Path
import sys
import tempfile
import gzip
import zipfile
import json

HERE = Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent/'castwrist'))
from replay import (np, Rotation, vector, read, save, sha, check_source, unpack, turns, angle, norm,
                    need, load, smooth, unit)
from roll import triangles, mesh, gap, Frame


def read_pair(root,k):
    original,_,raw,states,source = load(root,k)
    folders = [root/'casttrial/host-u5cq_o3x',root/'castfade/host-8d4s4ww6']
    proof = []
    samples = []
    rig = []
    for folder,anchor in zip(folders,['762b5c27e84c39e466ff42a82430f27529aeaf3f58afa04b3a1ab98e27a64516',
                                      'bcb01522dedb6c08dd221bb57f3bdc358e6ba1b7c3a09bc10706b0e86fdd5757']):
        need(sha(folder/'receipt.json')==anchor,'wrong capture')
        pack = folder/(k+'.directorpack')
        doc = json.loads(zipfile.ZipFile(pack).read('project.director'))
        proof.append(check_source(folder,k,sha(pack)))
        rig.append(unpack(read(folder/(k+'.world.json')),original['duration']))
        samples.append(read(folder/(k+'.states.json'))['states'])
    need(proof[0]['copy']==proof[1]['copy'] and proof[0]['files']['digits.bin']==proof[1]['files']['digits.bin'],
         'different inputs')
    rel = 'sources/Runtime/StagePlayback.HandGrip.cs'
    before,after = [(h/rel).read_text('utf8') for h in folders]
    old = 'ShiftWrist((lift+.0005f)*outward,1);'
    replacement = 'ShiftWrist((lift+.0005f)*outward,string.IsNullOrEmpty(q.holdTrack)?Mathf.Clamp01(weight):1);'
    need(before.count(old)==1 and before.replace(old,replacement)==after,'not a single intervention')
    report_path = folders[1].parent/'series-wtwerv34'
    need(sha(report_path/'series.json')=='4d3600226894dc5d2cdf1d737a3c9322a9c53e20962dfffb8e7fdd3f2636fa63',
         'wrong comparison')
    series = read(report_path/'series.json')
    record = series['records'][int(k)] if isinstance(series['records'],list) else series['records'][k]
    path = report_path/'report-oo3zvdwe'/(k+'.json')
    report = read(path)
    need(record['report']==sha(path) and report['receipt']==proof[1],'wrong surface evidence')
    need(len(samples[0])==len(samples[1])==len(states)==doc['duration'],'frame count')
    for t,(a,b) in enumerate(zip(*samples)):
        need(t==a['row']['tick']==b['row']['tick'] and all(a['row'][field]==b['row'][field]
             for field in ('owner','rotation','position','scale')),'object changed')
    return doc,[raw,*rig],[states,*samples],folders,dict(source=source['receipt'],full=proof[0],fade=proof[1]),report


def recover(final,blended,weight):
    """Extrapolate the shortest quaternion arc to zero applied weight."""
    need(0<=weight<1.,'not identifiable at full weight')
    residual = (final.inv()*blended).as_rotvec()/(1-weight)
    need(norm(residual)<np.pi,'non-unique rotation')
    return final*Rotation.from_rotvec(residual)


def arm(rig,c,role):
    return tuple(rig[c[role],c[role+'Hand']+part] for part in ('UpperArm','Forearm','Hand'))


def pose(chain,t):
    (a,u),(b,l),(c,h) = chain
    return a[t],b[t],c[t],u[t],u[t].inv()*l[t],h[t]


def undo(full,fade,w):
    a,b,c,u,fore,hand = full
    af,bf,cf,uf,lf,hf = fade
    need(norm(a-af)<.002 and turns(hand,hf)<.002,'rotating holder or shoulder')
    u0,v0 = recover(u,uf,w),recover(fore,lf,w)
    p = a+(u0*u.inv()).apply(b-a)
    q = p+(u0*v0*fore.inv()*u.inv()).apply(c-b)
    # Position reconstruction from the other pose is an independent check
    # on bone origins and the captured local-to-world transforms.
    bp = af+(u0*uf.inv()).apply(bf-af)
    cq = bp+(u0*v0*lf.inv()*uf.inv()).apply(cf-bf)
    need(max(norm(bp-p),norm(cq-q))<.002,'world re-projection')
    return q


def path_stats(chains):
    result = {}
    for key,chain in zip(('source','full','fade'),chains):
        (a,u),(e,l),(p,h) = chain
        steps = np.r_[0.,norm(np.diff(p,axis=0))]
        local = l.inv()*h
        result[key] = dict(tick=int(steps.argmax()),mm=float(steps.max()),step=steps.tolist(),
                           wrist=p.tolist(),elbow=e.tolist(),shoulder=a.tolist(),
                           worldTurn=np.r_[0.,turns(h[:-1],h[1:])].tolist(),
                           relativeTurn=np.r_[0.,turns(local[:-1],local[1:])].tolist())
    return result


def free_window(c,role):
    if role=='receiver':
        return range(c['frame']-c['approach'],c['frame'])
    return range(c['frame']+1,c['frame']+c['release']+1)


def fraction(c,role,t):
    width = c['approach' if role=='receiver' else 'release']
    return smooth(1.-abs(t-c['frame'])/width)


def observation(x,y):
    test = gap(mesh(x),mesh(y),limit=.016)
    return dict(pairs=test['pairs'],mm=test.get('mm'),lowerMm=test.get('lowerMm'))


def analyse(root,k,out):
    d,rigs,states,hosts,bindings,report = read_pair(root,k)
    c, = d['handoffs']
    slots = {}
    tracks = {}
    for role in ['giver','receiver']:
        slot, = [i for i,h in enumerate(states[-1][0]['row']['hands'])
                 if (h['actor'],h['hand'])==(c[role],c[role+'Hand'])]
        slots[role] = slot
        tracks[role] = path_stats([arm(r,c,role) for r in rigs])
        print(k,role,{name:(r['tick'],round(r['mm'],3)) for name,r in tracks[role].items()})
    result = dict(case=k,bindings=bindings,cut=c['frame'],roles=slots,tracks=tracks,
                  hasTrack=bool(c.get('holdTrack')),samples={})
    if c.get('holdTrack'):
        need(bindings['full']==bindings['fade'],'protected track changed')
        giver, = [v for v in d['actors'] if v['id']==c['giver']]
        result['actions'] = giver['actions']
        result['other'] = {}
        for name in ['Pelvis','Chest',c['giverHand']+'Shoulder',c['giverHand']+'Hand']:
            p = rigs[2][c['giver'],name][0]
            result['other'][name] = np.r_[0.,norm(np.diff(p,axis=0))].tolist()
        result['other']['prop'] = [r['positionMm'] for r in report['rows']]
        need(all(np.array_equal(q['source']['wrist'][t],q['fade']['wrist'][t])
                 for q in tracks.values() for t in range(c['frame']-c['approach'])),'different source blend')
    else:
        with gzip.open(hosts[0]/(k+'.mesh.gz')) as a,gzip.open(hosts[1]/(k+'.mesh.gz')) as b:
            for t,row in enumerate(report['rows']):
                old,new = Frame(a,t),Frame(b,t)
                need(old.sha==states[1][t]['geometry'] and new.sha==states[2][t]['geometry'],'wrong mesh')
                for role,slot in slots.items():
                    if t not in free_window(c,role):
                        continue
                    w = fraction(c,role,t)
                    arm_full,arm_fade = [pose(arm(r,c,role),t) for r in rigs[1:]]
                    pre = undo(arm_full,arm_fade,w)
                    full,weighted = arm_full[2]-pre,arm_fade[2]-pre
                    surface = states[2][t]['row']
                    q = Rotation.from_quat([surface['rotation'][s] for s in 'xyzw'])
                    axis = unit(q.apply(vector(c[role+'GripNormal'])/vector(surface['scale'])))
                    signed = float(axis@full)
                    off = float(norm(full-signed*axis))
                    need(off<.2 and signed>-.02,'projection outside measured tolerance')
                    o,p = triangles(old,slot),triangles(new,slot)
                    prop = triangles(new,4)
                    need(np.array_equal(prop,triangles(old,4)),'prop surface changed')
                    x,y = o-.001*full,p-.001*weighted
                    differences = norm(x-y)*1000
                    # Positive if the entire hand is already beyond the back
                    # of the prop, with a disjoint interval on this axis.
                    back = min(float((prop@axis).min()-(v@axis).max()) for v in (x,y))*1000
                    data = dict(tick=t,weight=w,axis=axis.tolist(),pre=pre.tolist(),full=full.tolist(),
                                fade=weighted.tolist(),fullProjection=signed,offAxis=off,
                                skinMedianMm=float(np.median(differences)),skinPeakMm=float(differences.max()),
                                preFromFull=observation(x,prop),preFromFade=observation(y,prop),
                                behindMm=back,measured=observation(p,prop),fullHit=observation(o,prop))
                    data['reported'] = row['hits'].get(str(slot)+'-4',{}).get('cross',0)
                    result['samples'].setdefault(role,[]).append(data)
            need(not a.read(1) and not b.read(1),'additional samples')
        for role,samples in result['samples'].items():
            seq = tracks[role]['fade']
            for x,y in zip(samples,samples[1:]):
                t = y['tick']
                a = np.asarray(y['pre'])-x['pre']
                b = np.asarray(y['fade'])-x['fade']
                need(abs(norm(a+b)-seq['step'][t])<.001,'step decomposition')
                y.update(preStepMm=float(norm(a)),correctionStepMm=float(norm(b)),actualStepMm=float(norm(a+b)),
                         preStep=a.tolist(),correctionStep=b.tolist())
    file = out/(k+'.fade.json')
    save(file,result)
    return dict(case=k,copy=bindings['fade']['copy'],sha=sha(file))


if __name__=='__main__':
    root = Path(sys.argv[1]).resolve(strict=True)
    area = root/'fadewrist'
    area.mkdir(exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix='cause-',dir=area))
    print(out,flush=True)
    save(out/'summary.json',[analyse(root,k,out) for k in '012'])
