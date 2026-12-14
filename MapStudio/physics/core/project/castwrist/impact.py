"""Check secondary risks, hand skin and pad distances of a rigid preview."""
import gzip
import json
import zipfile
from roll import Frame, triangles, mesh, gap, vector
from replay import (np, Rotation, load, read, sha, check_source, unpack, stats, peak,
                    need, save, Path, tempfile, sys)


def comparison(root,k):
    host = root/'casttrial/host-u5cq_o3x'
    series = root/'casttrial/series-_w0s6fh0'
    source,c,_,_,initial = load(root,k)
    need(sha(host/'receipt.json')=='762b5c27e84c39e466ff42a82430f27529aeaf3f58afa04b3a1ab98e27a64516'
         and sha(series/'series.json')=='1ba6a83d93aac95c53fa0553805e9785fc2ba82b5ffacefe465c1dc868597a36','wrong control')
    meta = read(series/'series.json')
    rec = meta['records'][int(k)] if isinstance(meta['records'],list) else meta['records'][k]
    pack = host/(k+'.directorpack')
    report = series/'report-qc722mza'/(k+'.json')
    trial = read(report)
    need(sha(pack)==rec['copy'] and check_source(host,k,sha(pack))==trial['receipt']
         and sha(report)==rec['report'],'control changed')
    after = json.loads(zipfile.ZipFile(pack).read('project.director'))
    before, = source.pop('handoffs')
    cue, = after.pop('handoffs')
    fields = sorted(name for name in set(before)|set(cue) if before.get(name)!=cue.get(name))
    need(source==after and fields in [['holdTrack'],['giverGripNormal','receiverGripNormal']],'confounded change')
    bones = unpack(read(host/(k+'.world.json')),source['duration'])
    hands = []
    states = read(host/(k+'.states.json'))['states']
    for role in ['giver','receiver']:
        h = dict(giver=c[role],giverHand=c[role+'Hand'])
        obs = stats(bones,h)
        record = dict(role=role,bend=peak(obs['bend']),atCut=float(obs['bend'][c['frame']]),
                      world=peak(obs['wristWorldStep']),relative=peak(obs['wristRelativeStep']))
        t = record['relative']['tick']
        normal = vector(cue[role+'GripNormal'])
        if t and np.linalg.norm(normal)>.0001:
            axis = Rotation.from_quat([states[t]['row']['rotation'][s] for s in 'xyzw']).apply(normal)
            p = bones[c[role],c[role+'Hand']+'Hand'][0]
            dp = p[t]-p[t-1]
            record.update(peakWorldStep=float(obs['wristWorldStep'][t]),wristStepMm=float(np.linalg.norm(dp)),
                          normalProjectionMm=float(dp@axis/np.linalg.norm(axis)))
        hands.append(record)
    print(k,fields,hands)
    return dict(case=k,source=initial['receipt'],trial=trial['receipt'],changed=fields,hands=hands)


def geometry(root,plan,k):
    _,cue,_,states,report = load(root,k)
    file = plan/(k+'.preview.json')
    entry, = [v for v in read(plan/'summary.json') if v['case']==k]
    guess = read(file)
    need(guess['copy']==report['receipt']['copy'] and entry['sha']==sha(file),'incorrect preview')
    if not guess['hands']:
        return dict(case=k,changed=False)
    result = []
    prior = {}
    hits = dict(before=[],preview=[])
    with gzip.open(root/'castinput/host-vmi2oavz'/(k+'.mesh.gz'),'rb') as stream:
        for t,s in enumerate(states):
            f = Frame(stream,t)
            need(f.sha==s['geometry'],'unbound frame')
            if t not in guess['ticks']:
                continue
            j = guess['ticks'].index(t)
            group = [triangles(f,i) for i in range(5)]
            unedited = group.copy()
            row = dict(tick=t,hands=[])
            for h in guess['hands']:
                slot = h['slot']
                old = report['rows'][t]['hands'][slot]
                r = Rotation.from_rotvec(np.radians(h['degrees'][j])*np.array(h['axis'][j]))
                p = np.array(h['anchorMm'][j])*.001
                group[slot] = p+(group[slot]-p)@r.as_matrix().T
                original = vector(s['pads'][slot]['rendered'])
                pad = p+r.apply(original-p)
                def distance(point):
                    return gap(mesh(np.tile(point,(1,3,1))),mesh(group[4]),limit=.09).get('mm')
                start = distance(original)
                if old['renderPadMm']<85.:
                    need(start is not None and abs(start-old['renderPadMm'])<.002,'wrong pad')
                hand = guess['geometry'][j]['pairs'][str(slot)+'-4']
                row['hands'].append(dict(slot=slot,padMm=distance(pad),padBefore=old['renderPadMm'],
                    skinMm=hand['mm'],skinBefore=old['skinMm'],padMoveMm=float(np.linalg.norm(pad-original)*1000.)))
            result.append(row)
            for name,g0 in [('before',unedited),('preview',group)]:
                if name in prior:
                    for alpha in (.25,.50,.75):
                        g = [mesh(a+(b-a)*alpha) for a,b in zip(prior[name],g0)]
                        for a in range(4):
                            for b in range(a+1,5):
                                value = gap(g[a],g[b],limit=.0001)
                                if value['pairs']:
                                    hits[name].append(dict(time=t-1+alpha,groups=[a,b],pairs=value['pairs']))
                prior[name] = g0
        need(not stream.read(1),'extra frames')
    print(k,'at cut',result[guess['ticks'].index(cue['frame'])])
    print(k,'quarter samples',hits)
    return dict(case=k,changed=True,copy=guess['copy'],plan=sha(file),rows=result,subframeHits=hits)


if __name__=='__main__':
    root,plan = [Path(v).resolve(strict=True) for v in sys.argv[1:]]
    out = Path(tempfile.mkdtemp(dir=root/'castwrist',prefix='impact-'))
    print(out,flush=True)
    save(out/'paired.json',[comparison(root,k) for k in '012'])
    save(out/'geometry.json',[geometry(root,plan,k) for k in '012'])
