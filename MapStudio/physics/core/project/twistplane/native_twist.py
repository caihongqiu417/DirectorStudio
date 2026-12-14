"""Independent comparison of the measured EX2+roll pass with both input plans."""
from seam import (sys,Path,tempfile,np,read,save,need,sha,Rotation,unit,angle,
                  length,Giver,shoulder,dynamics,check_source)
from fit import load,pose
from native import bind,signed_twist,rotation_error,parse_project
from check import validate


def track(tuned,base,poles,theta,axis,k):
    stem = k+'.'
    pack = stem+'directorpack'
    old,plain = parse_project(base/pack,'EX2')
    now,adjusted = parse_project(tuned/pack,'EX2')
    target = read(axis)
    need(target['copy']==sha(base/pack) and old==now and
         adjusted['calibration']==dict(axis=sha(axis),base=target['copy']),'different EX2 source or twist')
    need(len(target['frames'])==len(theta),'twist span')
    table = {v['tick']:v['give'] for v in adjusted['keys']}
    original = {v['tick']:v['give'] for v in plain['keys']}
    need(table.keys()==original.keys() and adjusted['plan']==plain['plan']==sha(poles),'unbound poles')
    values = []
    for i,r in enumerate(target['frames']):
        need(r['tick']==i,'untimed twist')
        for key in ('upperRadians','forearmRadians'):
            need(table.get(i,{}).get(key,0.)==r[key] and abs(r[key])<=np.pi and
                 (r[key]==0 or theta[i]!=0),'twist outside pole support')
        values.append((r['upperRadians'],r['forearmRadians']))
    return np.array(values).T


def run(root,original,plan,third,fit,base,corrections,tuned,k,out):
    doc,cue,source,receipt,raw,prior = load(root,original,plan,third,k)
    n = len(prior.a)
    name = k+'.'
    pole = fit/(name+'pole.json')
    axis = corrections/(name+'twist.json')
    theta = validate(read(pole),receipt['copy'],n)
    bare = bind(base,third,k,cue['frame'],source,receipt,pole,theta)
    signed = bind(tuned,third,k,cue['frame'],source,receipt,pole,theta)
    up,down = track(tuned,base,pole,theta,axis,k)
    report = read(corrections/(name+'report.json'))
    need(report['target']==sha(axis) and report['capture']==bare,'incorrect starting snapshot')
    worlds = [read(h/(name+'world.json')) for h in (original,third,base,tuned)]
    need(all(w['checkedReverse']==n==len(w['frames']) for w in worlds),'missing reverse')
    clavicles = [shoulder(w,cue) for w in worlds]
    initial = Giver(worlds[2],cue,slice(None))
    actual = Giver(worlds[3],cue,slice(None))
    elbow,upper,lower = pose(prior,theta)
    # The old measured elbow is only a comparison. Use the two actual
    # requested world axes, computed from the signed pole and third input.
    upper = Rotation.from_rotvec(unit(elbow-prior.a)*up[:,None])*upper
    lower = Rotation.from_rotvec(unit(prior.c-elbow)*down[:,None])*lower
    predicted = dict(elbowMeters=(elbow*.001).tolist(),upperXYZW=upper.as_quat().tolist(),
                     forearmXYZW=lower.as_quat().tolist(),pole=sha(pole),axis=sha(axis))
    expected = out/(name+'expected.json')
    save(expected,predicted)
    before,after = [read(h/(name+'states.json'))['states'] for h in (base,tuned)]
    series = {key:dynamics(m,clavicles[i]) for key,m,i in
              [('original',raw,0),('third',prior,1),('native',actual,3)]}
    for t,(a,b) in enumerate(zip(before,after,strict=True)):
        need(t==a['row']['tick']==b['row']['tick'],'bad sample time')
        need(all(a['row'][key]==b['row'][key] for key in ('owner','position','rotation','scale','contact')),
             ('prop changed',t))
        for u,v in zip(a['row']['hands'],b['row']['hands'],strict=True):
            if u['actor']!=cue['giver'] or u['hand']!=cue['giverHand']:
                need(u==v,('changed other hand',t))
            else:
                need(abs(v['bend']-series['native']['bend'][t])<.002,'bend cross-check')
    need(len(before)==len(after)==n,'short state')
    changes = dict(upperTwistDeg=signed_twist(prior.upper,actual.upper,prior.b-prior.a,actual.b-actual.a),
                   forearmTwistDeg=signed_twist(prior.lower,actual.lower,prior.c-prior.b,actual.c-actual.b),
                   elbowMm=length(actual.b-prior.b),upperDeg=rotation_error(prior.upper,actual.upper),
                   forearmDeg=rotation_error(prior.lower,actual.lower))
    for key in ('upperShoulderTwist','upperWorldTwist','forearmWorldTwist'):
        changes[key+'Delta'] = series['native'][key]-series['third'][key]
    error = dict(elbowMm=length(actual.b-elbow),shoulderMm=length(actual.a-prior.a),
                 wristMm=length(actual.c-prior.c),wristDeg=rotation_error(actual.wrist,prior.wrist),
                 middleFromWristMm=length(actual.finger-prior.finger),
                 upperDeg=rotation_error(actual.upper,upper),forearmDeg=rotation_error(actual.lower,lower),
                 clavicleDeg=rotation_error(clavicles[3],clavicles[1]),
                 upperLengthMm=abs(actual.r-prior.r),forearmLengthMm=abs(actual.s-prior.s),
                 bendDeg=abs(series['native']['bend']-angle(prior.c-elbow,prior.finger)),
                 upperTwistDeg=abs(changes['upperTwistDeg']-np.degrees(up)),
                 forearmTwistDeg=abs(changes['forearmTwistDeg']-np.degrees(down)),
                 elbowFromBaseMm=length(actual.b-initial.b),
                 wristFromBaseMm=length(actual.c-initial.c))
    groups = dict(**series,change=changes,error=error)
    peak = {name:{key:dict(value=float(abs(v).max()),tick=int(abs(v).argmax()))
             for key,v in metrics.items()} for name,metrics in groups.items()}
    need(all(abs(v).max()<.002 for v in error.values()),('pose mismatch',peak['error']))
    results = dict(schema='cine/armplane-check@1',original=source,prior=receipt,actual=signed,
                   candidate=sha(pole),prediction=sha(expected),calibration=dict(axis=sha(axis),base=bare['copy']),
                   peak=peak,data={name:{key:v.tolist() for key,v in metrics.items()} for name,metrics in groups.items()})
    save(out/(name+'native.json'),results)
    print(k,peak['error'],peak['native'],flush=True)


if __name__=='__main__':
    args = [Path(p).resolve(strict=True) for p in sys.argv[1:]]
    need(len(read(args[-1]/'receipt.json'))==2,'missing receipt')
    out = Path(tempfile.mkdtemp(prefix='native-',dir=args[0]/'twistplane'))
    print(out,flush=True)
    for k in '01':
        run(*args,k,out)
