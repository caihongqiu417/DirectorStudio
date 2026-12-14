"""Independent, read-only EX3 cuff intervention check. Does not run Unity."""
from probe import (np, Rotation, sys, Path, read, sha, save, need, unit, parse_project,
                   inputs, tempfile, check_source)
from search import pose

sys.path.insert(0,str(Path(__file__).resolve().parent.parent/'collarcheck'))
from inspect_collar import unpack, stats, key, states, difference, peak, turns


def pos(v):
    need(set(v)==set('xyz'),'invalid point')
    return np.array([-v['x'],v['y'],v['z']])


def rot(v):
    q = np.array([v['x'],-v['y'],-v['z'],v['w']])
    need(set(v)==set('xyzw') and abs(np.linalg.norm(q)-1.)<1.e-6,'invalid rotation')
    return Rotation.from_quat(q)


def checked_axis(a,b,before,after,radians):
    need(np.isfinite(radians) and abs(radians)<=np.radians(1.),'oversized increment')
    if not radians:
        need(before==after,'changed a zero rotation')
    axis = pos(b)-pos(a)
    need(np.linalg.norm(axis)>1.e-5,'degenerate segment')
    q = Rotation.from_rotvec(unit(axis)*radians)*rot(before)
    error = float(turns(q,rot(after)))
    need(error<1.e-7,'wrong applied rotation')
    return error


def check_pack(prior,after,trial,k):
    target = trial/(k+'.twist.json')
    before_doc,previous = parse_project(prior/(k+'.directorpack'),'EX3')
    candidate_doc,proposed = parse_project(after/(k+'.directorpack'),'EX3')
    plan = read(target)
    forecast = read(trial/(k+'.forecast.json'))
    copy_id = sha(prior/(k+'.directorpack'))
    need(copy_id==plan['copy']==forecast['copy'] and sha(target)==forecast['target'],'wrong plan')
    cue, = before_doc['handoffs']
    need(candidate_doc==before_doc and cue==previous['link'] and 'residual' not in previous and
         proposed.pop('residual')==dict(copy=copy_id,axis=sha(target)),'outside edit or stale track')
    need([r['tick'] for r in plan['frames']]==list(range(previous['duration'])),'invalid sample time')
    wanted = [item['tick'] for item in previous['keys'] if item['give'].get('lift')]
    errors,checked = [],[]
    for f,g in zip(previous['keys'],proposed['keys'],strict=True):
        t = f['tick']
        if t not in wanted:
            continue
        u,v = f['give'],g['give']
        need(t>cue['frame'] and u['active'] and f['owner']==cue['receiver'],'not released')
        for a,b,name,field in [('nextA','nextB','nextAq','upperRadians'),
                               ('nextB','nextC','nextBq','forearmRadians')]:
            errors.append(checked_axis(u[a],u[b],u[name],v[name],plan['frames'][t][field]))
            # Compare the rest of the complete document after removing only
            # the two independently validated field values.
            v[name] = u[name]
        checked.append(t)
    angles = np.array([[r['upperRadians'],r['forearmRadians']] for r in plan['frames']])
    need(checked and checked==np.flatnonzero(np.any(angles!=0,axis=1)).tolist()
         and previous==proposed,'outside corrections')
    return cue,np.degrees(angles),dict(target=sha(target),forecast=sha(trial/(k+'.forecast.json')),
                                      ticks=checked,trackMaxErrorDeg=max(errors))


def run(root,trial,host,out,k):
    _,previous,_,report,m,clav = inputs(root,k)
    cue,angles,binding = check_pack(previous,host,trial,k)
    path = k+'.'
    signed = check_source(host,k,sha(host/(path+'directorpack')))
    old = report['ex3']
    need(signed['files']['digits.bin']==old['files']['digits.bin'] and all(
        signed[h]==old[h] for h in ('duration','fps','frame')),'wrong take')
    n,fps = signed['duration'],signed['fps']
    labels = {}
    prior,actual = [unpack(read(folder/(path+'world.json')),n,labels) for folder in (previous,host)]
    expected = prior.copy()
    pred = pose(m,angles)
    for part,orientation in [('UpperArm',pred.upper),('Forearm',pred.lower)]:
        j = key(cue,part)
        expected[j] = prior[j][0],orientation
    ex3,plan,native = [stats(b,cue) for b in (prior,expected,actual)]
    need(all(np.array_equal(v,report['data']['ex3'][k]) for k,v in ex3.items()),'EX3 changed')
    changed,joints = difference(prior,actual,cue)
    changed['palmMm'] = states(read(previous/(path+'states.json'))['states'],
                               read(host/(path+'states.json'))['states'],cue,native,n)
    error,_ = difference(expected,actual,cue)
    for name in plan:
        error[name] = abs(plan[name]-native[name])
    data = dict(ex2={h:np.array(v) for h,v in report['data']['ex2'].items()},ex3=ex3,
                plan=plan,native=native,change=changed,error=error)
    peaks = {name:{h:peak(v) for h,v in rows.items()} for name,rows in data.items()}
    speed = {name:{h:dict(tick=v['tick'],degreesPerSecond=v['value']*fps)
                   for h,v in rows.items() if h.endswith(('Step','Twist'))}
             for name,rows in peaks.items() if name not in ('change','error')}
    diagnostics = dict(schema='cine/cuffcheck@1',ex2=report['ex2'],ex3=old,actual=signed,
                       binding=binding,peaks=peaks,speed=speed,joints=joints,
                       data={name:{h:v.tolist() for h,v in rows.items()} for name,rows in data.items()})
    file = out/(k+'.native.json')
    save(file,diagnostics)
    print(k,binding,'peak elbow',[(s,v['elbowRelativeStep']) for s,v in speed.items()],flush=True)
    print(k,'world and palm',peaks['change'],'largest errors',
          sorted([(v['value'],f) for f,v in peaks['error'].items()],reverse=True)[:6],flush=True)
    need(all(v.max()<.002 for v in error.values()),'native pose deviates from forecast')
    need(all(v.max()<.002 for field,v in changed.items() if field not in ('shoulderDeg','elbowDeg')),
         'fixed endpoint deviates')
    protect = np.flatnonzero(np.all(angles==0,axis=1))
    need(all(abs(v[protect]).max()<.002 for v in changed.values()),'outside intervention')
    need(speed['native']['elbowRelativeStep']['degreesPerSecond']<=576.,'elbow speed target')
    need(all(peak(v)['value']<=peaks['ex3'][field]['value']+.002 for field,v in native.items()
             if field.endswith(('Step','Twist','Second'))),'angular peak exceeded')
    return dict(case=k,copy=signed['copy'],ex3=old['copy'],target=binding['target'],sha=sha(file))


if __name__=='__main__':
    root,trial,host = [Path(v).resolve(strict=True) for v in sys.argv[1:]]
    need(len(read(host/'receipt.json'))==2,'incomplete readback')
    out = Path(tempfile.mkdtemp(prefix='native-',dir=root/'cufffit'))
    print(out,flush=True)
    save(out/'summary.json',[run(root,trial,host,out,k) for k in '01'])
