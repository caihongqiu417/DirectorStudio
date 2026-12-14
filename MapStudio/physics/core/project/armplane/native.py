"""Read completed EX2 evidence. Measure axial roll separately from swing."""
import hashlib
import json
import zipfile
from fit import (Path, sys, np, Rotation, tempfile, Giver, sha, load, save, read, need,
                 unit, angle, length, turn, step, pose, measure, peaks, check_source)
from check import validate


def signed_twist(old,new,v,w):
    """Subtract shortest swing. What remains rotates about the new bone axis."""
    swing = turn(v,w)
    rest = new*old.inv()*swing.inv()
    return np.degrees((rest.as_rotvec()*unit(w)).sum(-1))


def temporal_twist(q,v):
    return signed_twist(q[:-1],q[1:],v[:-1],v[1:])


def rotation_error(old,new):
    return np.degrees((old.inv()*new).magnitude())


def shoulder(world,cue):
    joints = []
    for f in world['frames']:
        actor, = [a for a in f['actors'] if a['id']==cue['giver']]
        j, = [p for p in actor['joints'] if p['name']==cue['giverHand']+'Shoulder']
        joints.append([j['rotation'][axis] for axis in 'xyzw'])
    return Rotation.from_quat(joints)


def dynamics(m,clavicle):
    parent = clavicle.inv()
    upper = m.b-m.a
    fore = m.c-m.b
    seq = dict(upperWorldStep=step(m.upper),forearmWorldStep=step(m.lower),
               wristWorldStep=step(m.wrist),
               wristRelativeStep=step(m.lower.inv()*m.wrist),
               elbowRelativeStep=step(m.upper.inv()*m.lower),
               shoulderRelativeStep=step(parent*m.upper),
               upperWorldTwist=temporal_twist(m.upper,upper),
               upperShoulderTwist=temporal_twist(parent*m.upper,parent.apply(upper)),
               forearmWorldTwist=temporal_twist(m.lower,fore),
               elbowStepMm=length(np.diff(m.b,axis=0)))
    values = {k:np.r_[0.,v] for k,v in seq.items()}
    values.update(bend=angle(fore,m.finger),fold=angle(upper,fore),
                  elbowSecondMm=np.r_[0.,length(np.diff(m.b,n=2,axis=0)),0.])
    return values


def parse_project(path,prefix):
    with zipfile.ZipFile(path) as pack:
        doc = json.loads(pack.read('project.director'))
    a,token,text = doc['handoffs'][0].pop('holdTrack').split('.',2)
    need(a==prefix and hashlib.sha256(text.encode()).hexdigest()==token,'invalid tape')
    return doc,json.loads(text)


def bind(current,parent,k,kid,source,receipt,target,theta):
    need(len(read(current/'receipt.json'))==2,'incomplete host')
    pack = current/(k+'.directorpack')
    signed = check_source(current,k,sha(pack))
    doc,track = parse_project(pack,'EX2')
    prior,old = parse_project(parent/(k+'.directorpack'),'EX1')
    need(doc==prior and track['schema']=='cine/swivel@1' and track['source']==source['copy']
         and track['parent']==receipt['copy'] and track['parentPlan']==old['plan']
         and track['parentWorld']==receipt['files']['world.json'] and track['plan']==sha(target),
         'track binding')
    entries = [v for v in track['keys'] if 'radians' in v['give']]
    need([v['tick'] for v in entries]==np.flatnonzero(theta).tolist()
         and all(v['give']['radians']==theta[v['tick']] for v in entries),'different pole')
    need(signed['files']['digits.bin']==receipt['files']['digits.bin'] and
         signed['duration']==len(theta) and signed['frame']==kid,'wrong sample')
    return signed


def check(root,original,plan,host,fit,current,k,out):
    doc,cue,source,receipt,base,prior = load(root,original,plan,host,k)
    n = len(prior.a)
    path = fit/(k+'.pole.json')
    theta = validate(read(path),receipt['copy'],n)
    meta = read(fit/(k+'.analysis.json'))
    need(meta['target']==sha(path) and meta['capture']==receipt,'wrong prediction')
    signed = bind(current,host,k,cue['frame'],source,receipt,path,theta)
    worlds = [read(h/(k+'.world.json')) for h in (original,host,current)]
    need(all(w['checkedReverse']==n==len(w['frames']) for w in worlds),'incomplete reverse')
    left,right = [read(h/(k+'.states.json'))['states'] for h in (host,current)]
    now = Giver(worlds[-1],cue,slice(None))
    e,upper,lower = pose(prior,theta)
    need(length(np.asarray(meta['elbowMeters'])*1000-e).max()<1e-7,'wrong stored elbow')
    need(rotation_error(upper,Rotation.from_quat(meta['upperXYZW'])).max()<1e-6 and
         rotation_error(lower,Rotation.from_quat(meta['forearmXYZW'])).max()<1e-6,'wrong stored rotations')
    clavicles = [shoulder(w,cue) for w in worlds]
    error = dict(elbowMm=length(now.b-e), shoulderMm=length(now.a-prior.a),
                 wristMm=length(now.c-prior.c),wristDeg=rotation_error(now.wrist,prior.wrist),
                 middleFromWristMm=length(now.finger-prior.finger),
                 upperDeg=rotation_error(now.upper,upper),forearmDeg=rotation_error(now.lower,lower),
                 clavicleDeg=rotation_error(clavicles[-1],clavicles[-2]),
                 upperLengthMm=abs(now.r-prior.r),forearmLengthMm=abs(now.s-prior.s),
                 bendDeg=abs(angle(now.c-now.b,now.finger)-meta['series']['preview']['bend']))
    # These rolls describe changes to each held pose. They are distinct
    # from the actual actor's frame-to-frame twists below.
    changes = dict(upperTwistDeg=signed_twist(prior.upper,now.upper,prior.b-prior.a,now.b-now.a),
                   forearmTwistDeg=signed_twist(prior.lower,now.lower,prior.c-prior.b,now.c-now.b),
                   elbowMm=length(now.b-prior.b),upperDeg=rotation_error(prior.upper,now.upper),
                   forearmDeg=rotation_error(prior.lower,now.lower))
    series = {name:dynamics(m,parent) for name,m,parent in zip(
        ('original','third','native'),(base,prior,now),clavicles,strict=True)}
    for t,(a,b) in enumerate(zip(left,right,strict=True)):
        need(a['row']['tick']==b['row']['tick']==t,'frame')
        need(all(a['row'][key]==b['row'][key] for key in ('owner','position','rotation','scale','contact')),
             ('prop changed',t))
        for u,v in zip(a['row']['hands'],b['row']['hands'],strict=True):
            if u['actor']!=cue['giver'] or u['hand']!=cue['giverHand']:
                need(u==v,('other hand changed',t))
            else:
                need(abs(v['bend']-series['native']['bend'][t])<.002,'wrong wrist reference')
    need(len(left)==len(right)==n,'missing measurements')
    for key in ('upperShoulderTwist','upperWorldTwist','forearmWorldTwist'):
        changes[key+'Delta'] = series['native'][key]-series['third'][key]
    groups = dict(**series,change=changes,error=error)
    peak = {name:{key:dict(value=float(abs(v).max()),tick=int(abs(v).argmax()))
             for key,v in metrics.items()} for name,metrics in groups.items()}
    results = dict(schema='cine/armplane-check@1',original=source,prior=receipt,actual=signed,
                   candidate=sha(path),prediction=sha(fit/(k+'.analysis.json')),peak=peak,
                   data={name:{key:v.tolist() for key,v in metrics.items()} for name,metrics in groups.items()})
    save(out/(k+'.native.json'),results)
    print(k,'errors',peak['error'],'changes',peak['change'],flush=True)
    for t in [cue['frame'],*range(cue['frame']+5,min(n,cue['frame']+10))]:
        print(t,{key:round(float(value[t]),4) for key,value in series['native'].items()})
    need(all(abs(v).max()<.002 for v in error.values()),'prediction drift')
    need(max(abs(changes[key]).max() for key in ('upperTwistDeg','forearmTwistDeg'))<.002,'extra roll')


if __name__=='__main__':
    root,original,plan,host,fit,current = [Path(p).resolve(strict=True) for p in sys.argv[1:]]
    need(len(read(current/'receipt.json'))==2,'incomplete host')
    out = Path(tempfile.mkdtemp(prefix='native-',dir=root/'armplane'))
    print(out,flush=True)
    for k in '01':
        check(root,original,plan,host,fit,current,k,out)
