"""Full scan, actual bend/forearm/translation and released-hand gap checks."""
from clearance_fit import (Path, sys, tempfile, np, Giver, length, step, read, save, need,
                           sha, controls, check_source, frames, triangles, surface, arm,
                           native_source)
from review import scan, tool, vec, Rotation


def unchanged(parent, target, start):
    need(parent['copy']==target['copy'],'wrong original')
    touched = []
    for i,(a,b) in enumerate(zip(parent['frames'],target['frames'],strict=True)):
        need(i==a['tick']==b['tick'] and a['receiverDelta']==b['receiverDelta'],'receiver changed')
        if a['giverDelta']!=b['giverDelta']:
            need(i>start, 'earlier owner or transfer changed')
            touched.append(i)
    return touched


def physical(world, baseline, states, cue, slot, clip):
    """Read actual shoulders, elbows, wrists and local wrist rotations."""
    hand = [s['row']['hands'][slot] for s in states[clip]]
    def rotations(key):
        return Rotation.from_quat([[v[key][q] for q in 'xyzw'] for v in hand])
    def jumps(v):
        return length(np.diff(v,axis=0))
    a,e,d = arm(world,cue,'giver')[clip].transpose(1,0,2)
    _,b,c = arm(baseline,cue,'giver')[clip].transpose(1,0,2)
    model = Giver(world,cue,clip)
    upper = step(model.upper)
    bend = np.array([h['bend'] for h in hand])
    measured = model.measure(np.zeros_like(d))
    need(np.max(np.abs(bend-measured['bend']))<.002,'bend reference mismatch')
    return dict(bend=bend,wrist=length(d-c),elbow=length(e-b),elbowStep=jumps(e),wristStep=jumps(d),
                elbowEditStep=jumps(e-b),wristEditStep=jumps(d-c),upperTurn=upper,
                forearmTurn=step(rotations('forearm')),relativeTurn=step(rotations('relative')),
                wristTurn=step(rotations('rotation')))


def subframes(geometry, start, end, stride=16, cap=.006):
    """Distance to the prop. Lower bounds are deliberately not exact distances."""
    results = []
    for tick in range(start,end):
        a,b = geometry[tick]
        x,y = geometry[tick+1]
        # Relative speeds over any pair of triangles lie inside this box.
        u,v = [(p-q).reshape(-1,3)*1000 for p,q in [(x,a),(y,b)]]
        speed = np.linalg.norm(np.maximum(u.max(0)-v.min(0),v.max(0)-u.min(0)))
        points = []
        for i in range(stride+1):
            t = tick+i/stride
            q = surface(geometry,t,np.zeros(3),cap)
            if 'mm' in q:
                points.append(dict(t=t,mm=q['mm'],triangles=[w['index'] for w in q['witness']]))
            else:
                points.append(dict(t=t,lowerMm=q['lowerMm']))
        def value(p):
            return p.get('mm',p.get('lowerMm'))
        closest = min(points,key=value)
        lower = max(0.,value(closest)-speed/(2*stride))
        results.append(dict(tick=tick,minimumSample=closest,lowerBoundMm=float(lower),
                            relativeBoundMmPerFrame=float(speed),samples=points))
    return results


def compare(root,host,fit,old,prev,out,previous,current,k):
    doc,cue,rows,slots,copy,_ = controls(root,k)
    name = k+'.'
    start = cue['frame']
    clip = slice(start,min(len(rows),start+round(doc['fps']*.5)+1))
    meta = read(fit/(name+'plan.json'))
    need(meta['parent']==sha(old/(name+'target.json')),'parent mismatch')
    changed = unchanged(read(old/(name+'target.json')),read(fit/(name+'target.json')),start)
    need(changed==meta['changed'],'wrong support')
    base = read(host/(name+'world.json'))
    source = check_source(host,k,copy)
    def records(native,plan,report):
        pack = native_source(native,k,source,plan/(name+'target.json'),doc)
        received = check_source(native,k,pack)
        note = read(report/(name+'scan.json'))
        need(note['copy']==pack and note['mode']=='native' and note['target']==sha(plan/(name+'target.json'))
             and note['flags']==note['unresolved']==0,'incomplete scan')
        world = read(native/(name+'world.json'))
        state = read(native/(name+'states.json'))['states']
        need(world['checkedReverse']==len(rows),'reverse not verified')
        body = physical(world,base,state,cue,slots[0],clip)
        geometry = {}
        for t,f in frames(root,k,native,pack):
            need(f.sha==note['rows'][t]['geometry'],'scan geometry')
            if start < t < clip.stop:
                geometry[t] = triangles(f,slots[0]),triangles(f,4)
        detail = subframes(geometry,start+1,clip.stop-1)
        return note, state, body, detail, received
    a,s,first,past,prior = records(previous,old,prev)
    b,t,last,now,actual = records(current,fit,out)
    need(prior==meta['capture'],'capture changed')
    for i,(u,v) in enumerate(zip(s,t,strict=True)):
        if i not in changed:
            need(u==v,('unexpected frame changed',i))
        for j in range(4):
            if j!=slots[0]:
                need(u['row']['hands'][j]==v['row']['hands'][j] and u['pads'][j]==v['pads'][j],
                     ('other hand changed',i,j))
        need(a['rows'][i]['holder']==b['rows'][i]['holder'],'holder distance')
    groups = {}
    for key,v in first.items():
        diff = last[key]-v
        groups[key] = dict(before=v.tolist(), after=last[key].tolist(),
                           peakBefore=float(v.max()),peakAfter=float(last[key].max()),
                           peakDifference=float(last[key].max()-v.max()),
                           maxIncreaseAtTick=float(diff.max()),
                           maxIncreaseTick=int(start+np.argmax(diff)+(len(diff)<len(first['bend']))))
    def near(report):
        return [r['tick'] for r in report['rows'][start+1:] if r['giver']['skinMm']<=1.5]
    def short(items):
        return [d['minimumSample'] for d in items if d['minimumSample'].get('mm',float('inf'))<=1.5]
    result = dict(schema='cine/farewell-check@1',original=copy,parent=prior,proposal=actual,
                  target=meta['target'],transfer=start,first=start,last=clip.stop-1,changed=changed,
                  nearBefore=near(a),nearAfter=near(b),maxExtraMm=float(length(np.array(meta['additionalMm'])).max()),
                  metrics=groups,frames=[dict(tick=j,prior=u['giver'],current=v['giver'],holder=v['holder'])
                                     for j,(u,v) in enumerate(zip(a['rows'],b['rows'],strict=True))],
                  stride=16,oldNearBetween=short(past),newNearBetween=short(now),
                  interpolatedBefore=past,interpolatedAfter=now)
    save(out/(name+'comparison.json'),result)
    print(k,result['nearBefore'],result['nearAfter'],result['newNearBetween'],flush=True)
    need(not result['nearAfter'] and groups['bend']['maxIncreaseAtTick']<.001,'release or bend')
    for key,detail in groups.items():
        need(detail['peakDifference']<=.001, (key,detail['peakDifference']))


if __name__=='__main__':
    root,host,fit,*extra = [Path(v).resolve(strict=True) for v in sys.argv[1:]]
    need(len(extra) in (0,4), 'expected old targets, old scan, previous capture and new capture')
    out = Path(tempfile.mkdtemp(dir=root/'farewell',prefix='native-' if extra else 'check-'))
    print(out,flush=True)
    env = tool(out)
    result = [scan(root,host,fit,out,env,k,extra[-1] if extra else None) for k in '01']
    save(out/'summary.json',result)
    need(all(q['flags']==q['unresolved']==0 and q['minimumMm']>0 and q['peakHoldMm']<=1.5
             for q in result),'unapproved geometry')
    if extra:
        old,prev,previous,current = extra
        for k in '01':
            compare(root,host,fit,old,prev,out,previous,current,k)
