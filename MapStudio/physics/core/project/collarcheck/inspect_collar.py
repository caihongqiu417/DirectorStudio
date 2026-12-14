"""Verify EX3 world-space readback against EX2 and the signed SDK plan."""
from pathlib import Path
import copy
import sys
import tempfile
import numpy as np
from scipy.spatial.transform import Rotation

HERE = Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent/'armplane'))
from fit import read,save,need,sha,check_source
from native import parse_project

NAMES = dict(collar='Shoulder',upper='UpperArm',lower='Forearm',hand='Hand')
XYZ = np.array([-1,1,1])
XYZW = np.array([1,-1,-1,1])


def norm(x):
    return np.linalg.norm(x,axis=-1)


def angle(x,y):
    need(np.all(norm(x)>1.e-8) and np.all(norm(y)>1.e-8),'zero bone length')
    return np.degrees(np.arctan2(norm(np.cross(x,y)),(x*y).sum(-1)))


def turns(p,q):
    return np.degrees((p.inv()*q).magnitude())


def twist(q,axis):
    # Express the increment around the starting bone in that frame's
    # coordinates. Its axial component separates swing and roll.
    unit = axis/norm(axis)[:,None]
    step = (q[1:]*q[:-1].inv()).as_quat()
    step[step[:,3]<0]*=-1
    return np.r_[0.,np.degrees(2*np.arctan2((step[:,:3]*unit[:-1]).sum(1),step[:,3]))]


def peak(x):
    tick = int(np.argmax(abs(x)))
    return dict(tick=tick,value=float(abs(x[tick])))


def key(cue,part):
    return cue['giver'],cue['giverHand']+part


def vectors(p,q):
    xyz = np.asarray(p,float)
    rot = np.asarray(q,float)
    need(xyz.ndim==2 and xyz.shape[1]==3 and rot.shape==(len(xyz),4) and
         np.isfinite(xyz).all() and np.isfinite(rot).all() and
         np.max(abs(norm(rot)-1))<1.e-4,'invalid joint or rotation')
    return xyz*1000,Rotation.from_quat(rot)


def unpack(world,n,bindings=None):
    need(world['checkedReverse']==len(world['frames'])==world['duration']==n,'reverse or duration')
    pairs = {}
    if bindings is None:
        bindings = {}
    for t,row in enumerate(world['frames']):
        need(row['tick']==t,'world order')
        visited = set()
        for actor in row['actors']:
            for j in actor['joints']:
                name = (actor['id'],j['name'])
                need(name not in visited,'duplicate bone')
                need(bindings.setdefault(name,j['source'])==j['source'],'different rig mapping')
                visited.add(name)
                points,quats = pairs.setdefault(name,([],[]))
                points.append([j['position'][c] for c in 'xyz'])
                quats.append([j['rotation'][c] for c in 'xyzw'])
        need(visited==pairs.keys(),'bone set changed')
    need(all(len(p)==n for p,q in pairs.values()),'missing bone')
    return {j:vectors(p,q) for j,(p,q) in pairs.items()}


def planned(before,cue,poses):
    result = before.copy()
    for j,part in NAMES.items():
        p = np.asarray([r[j]['p'] for r in poses])*XYZ
        q = np.asarray([r[j]['q'] for r in poses])*XYZW
        result[key(cue,part)] = vectors(p,q)
    return result


def stats(bones,cue):
    ((o,collar),(a,upper),(b,lower),(c,hand)) = [bones[key(cue,v)] for v in NAMES.values()]
    middle = bones[key(cue,'Middle1')][0]
    result = dict(fold=angle(b-a,c-b),bend=angle(c-b,middle-c),reachMm=norm(c-a),
                  clavicleLengthMm=norm(a-o),upperLengthMm=norm(b-a),forearmLengthMm=norm(c-b),
                  upperWorldTwist=twist(upper,b-a),forearmWorldTwist=twist(lower,c-b),
                  upperShoulderTwist=twist(collar.inv()*upper,collar.inv().apply(b-a)))
    for name,q in [('collarWorld',collar),('upperWorld',upper),('forearmWorld',lower),('wristWorld',hand),
                   ('shoulderRelative',collar.inv()*upper),('elbowRelative',upper.inv()*lower),
                   ('wristRelative',lower.inv()*hand)]:
        inc = np.degrees((q[1:]*q[:-1].inv()).as_rotvec())
        result[name+'Step'] = np.r_[0.,norm(inc)]
        result[name+'Second'] = np.r_[0.,norm(np.diff(inc,axis=0)),0.]
    for name,p in [('shoulder',a),('elbow',b),('wrist',c)]:
        result[name+'StepMm'] = np.r_[0.,norm(np.diff(p,axis=0))]
        result[name+'SecondMm'] = np.r_[0.,norm(np.diff(p,n=2,axis=0)),0.]
    result['foldStep'] = np.r_[0.,abs(np.diff(result['fold']))]
    return result


def difference(before,after,cue):
    need(before.keys()==after.keys(),'skeleton mismatch')
    out = {}
    summaries = []
    group = dict(zip([key(cue,v) for v in NAMES.values()],['clavicle','shoulder','elbow','wrist']))
    for name,(p,q) in before.items():
        v,r = after[name]
        mm,degrees = norm(v-p),turns(q,r)
        part = group.get(name)
        if not part:
            if name[0]!=cue['giver']:
                part = 'receiver'
            elif name[1].startswith(cue['giverHand']) and name[1][-1].isdigit():
                part = 'fingers'
            else:
                part = 'other'
        for label,values in [('Mm',mm),('Deg',degrees)]:
            out[part+label] = np.maximum(out.get(part+label,0.),values)
        summaries.append(dict(actor=name[0],bone=name[1],group=part,
                              positionMm=peak(mm),rotationDeg=peak(degrees)))
    return out,summaries


def check_plan(plan,old,after,shift):
    n = len(old['fold'])
    data = plan['data']
    fields = {'wrist':'wristRelativeStep','elbow':'elbowRelativeStep','shoulder':'shoulderRelativeStep',
              'collar':'collarWorldStep','travel':'elbowStepMm'}
    for label,m in [('before',old),('after',after)]:
        rows = data[label]['rows']
        need(len(rows)==n and [r['tick'] for r in rows]==list(range(n)),'plan length')
        for col,keyname in fields.items():
            need(np.max(abs(np.array([row[col] for row in rows])-m[keyname]))<.0001,('plan mismatch',label,col))
        for col,keyname in [('upperMM','shoulderMm'),('lowerMM','elbowMm')]:
            need(np.max(abs(np.array([row[col] for row in rows])-(shift[keyname] if label=='after' else 0)))<.0001,
                 ('plan translation',label,col))
    need([j for j,v in enumerate(data['after']['rows']) if v['degrees']!=0]==data['changed'],
         'plan support')
    for keyname in ('wristMm','wristDeg','clavicleMm'):
        need(shift[keyname].max()<1e-7,'plan moved a fixed endpoint')
    need(np.max(abs(shift['clavicleDeg']-np.abs([v['degrees'] for v in data['after']['rows']])))<.0001,
         'collar angle')
    for name,limit in [('clavicleDeg','arcDeg'),('shoulderMm','maxShiftMM'),('elbowMm','maxElbowMM')]:
        need(shift[name].max()<=plan['options'][limit]+1.e-6,('plan limit',name))
    outside = np.array([i not in data['changed'] for i in range(n)])
    need(all(abs(v[outside]).max()<1e-6 for v in shift.values()),'plan changed a protected tick')


def proposed_track(track,source,plan,world,cue,digest):
    def xyz(v):
        return dict(zip('xyz',v,strict=True))
    def xyzw(v):
        return dict(zip('xyzw',v,strict=True))
    patch = copy.deepcopy(track)
    patch.update(schema='cine/clavicle@1',control=source['copy'],shoulder=digest)
    keys = {row['tick']:row['give'] for row in patch['keys']}
    for t in plan['data']['changed']:
        need(plan['options']['allowed'][t] and t>cue['frame'] and 'radians' in keys[t] and keys[t]['active'],
             'unapproved lift')
        actor, = [a for a in world['frames'][t]['actors'] if a['id']==cue['giver']]
        shoulder, = [j for j in actor['joints'] if j['name']==cue['giverHand']+'Shoulder']
        q = [shoulder['rotation'][c]*sign for c,sign in zip('xyzw',[1,-1,-1,1])]
        pose = plan['data']['poses'][t]
        keys[t].update(lift=True,baseP=xyz(pose['collar']['p']),baseQ=xyzw(q),
                       nextBaseQ=xyzw(pose['collar']['q']),nextA=xyz(pose['upper']['p']),
                       nextAq=xyzw(pose['upper']['q']),nextB=xyz(pose['lower']['p']),
                       nextBq=xyzw(pose['lower']['q']))
    return patch


def states(old,actual,cue,measured,n):
    need(len(old)==len(actual)==n,'state length')
    checks = []
    palms = []
    for t,(a,b) in enumerate(zip(old,actual,strict=True)):
        x,y = a['row'],b['row']
        need(t==x['tick']==y['tick'],'pose time')
        for field in ('owner','contact','position','rotation','scale','reachable','authored','authoredRotation',
                      'description','gripApplied','skinCalibrated'):
            need(x[field]==y[field],('prop changed',field,t))
        need(len(x['hands'])==len({(h['actor'],h['hand']) for h in x['hands']})==4,'missing hand')
        for lhs,rhs in zip(x['hands'],y['hands'],strict=True):
            if (lhs['actor'],lhs['hand'])!=(cue['giver'],cue['giverHand']):
                need(lhs==rhs,('other hand changed',t))
            else:
                need((rhs['actor'],rhs['hand'])==(cue['giver'],cue['giverHand']),'different hand')
                palms.append(norm(np.array([lhs['palm'][c]-rhs['palm'][c] for c in 'xyz']))*1000)
                checks.append(abs(rhs['bend']-measured['bend'][t]))
    need(len(checks)==n and max(checks)<.002,'bend readback mismatch')
    return np.array(palms)


def increase(before,after):
    v = after-before
    i = int(np.argmax(v))
    return dict(peak=float(v[i]),tick=i,ticks=np.flatnonzero(v>.002).tolist(),delta=v.tolist())


def tradeoffs(old,new,options):
    """Mark the frame absorbing the extra motion as well as the global peak."""
    fps = options['fps']
    limit = options['limitDps']
    labels = ['bend','foldStep','shoulderRelativeStep','elbowRelativeStep','wristRelativeStep',
              'elbowStepMm','elbowSecondMm']
    changes = {label:increase(old[label],new[label]) for label in labels}
    excess = new['elbowRelativeStep']*fps-limit
    return dict(increases=changes,elbowLimitDps=limit,
                excess=[dict(tick=int(t),degreesPerSecond=float(excess[t]))
                        for t in np.flatnonzero(excess>0)])


def report(old,plans,k,out,current=None):
    name = k+'.'
    file = plans/(k+'-small.json')
    plan = read(file)
    doc,track = parse_project(old/(name+'directorpack'),'EX2')
    cue, = doc['handoffs']
    source = check_source(old,k,sha(old/(name+'directorpack')))
    need(source==plan['proof'] and not cue['missOnPurpose'] and track['schema']=='cine/swivel@1',
         'bad baseline')
    fps,n = source['fps'],source['duration']
    w = read(old/(name+'world.json'))
    need(fps==w['fps']==doc['fps']==plan['data']['fps']==plan['options']['fps'],'wrong rate')
    bindings = {}
    before = unpack(w,n,bindings)
    predicted = planned(before,cue,plan['data']['poses'])
    shift,_ = difference(before,predicted,cue)
    a,b = stats(before,cue),stats(predicted,cue)
    check_plan(plan,a,b,shift)
    patch = proposed_track(track,source,plan,w,cue,sha(file))
    proofs = dict(ex2=source,plan=sha(file),ex3=None)
    changed = plan['data']['changed']
    if current:
        signature = sha(current/(name+'directorpack'))
        newdoc,tape = parse_project(current/(name+'directorpack'),'EX3')
        need(doc==newdoc and patch==tape,'different track or changed project')
        receipt = check_source(current,k,signature)
        need(receipt['frame']==cue['frame'] and receipt['fps']==fps and receipt['duration']==n
             and source['files']['digits.bin']==receipt['files']['digits.bin'],'bad capture')
        proofs['ex3'] = receipt
        frame_data = read(current/(name+'world.json'))
        need(frame_data['fps']==fps,'new capture rate')
        target = unpack(frame_data,n,bindings)
        measured = stats(target,cue)
        palm = states(read(old/(name+'states.json'))['states'],read(current/(name+'states.json'))['states'],
                      cue,measured,n)
    else:
        target = predicted
        measured = b
    changes,joints = difference(before,target,cue)
    if current:
        changes['palmMm'] = palm
    error,_ = difference(predicted,target,cue)
    for field in ('bend','fold','elbowRelativeStep','shoulderRelativeStep','wristRelativeStep','elbowStepMm'):
        error[field] = abs(measured[field]-b[field])
    for field in ('clavicleLengthMm','upperLengthMm','forearmLengthMm'):
        error[field] = abs(measured[field]-a[field])
    metrics = dict(ex2=a,plan=b,change=changes)
    if current:
        metrics.update(ex3=measured,error=error)
    peaks = {label:{col:peak(v) for col,v in values.items()} for label,values in metrics.items()}
    detail = {label:{col:v.tolist() for col,v in values.items()} for label,values in metrics.items()}
    speed = {label:{col:dict(tick=h['tick'],degreesPerSecond=h['value']*fps)
                    for col,h in values.items() if col.endswith('Step') or col.endswith('Twist')}
             for label,values in peaks.items() if label in ('ex2','ex3','plan')}
    notes = tradeoffs(a,measured,plan['options'])
    result = dict(schema='cine/collarcheck@1',mode='native' if current else 'plan-only',**proofs,
                  fps=fps,changed=changed,actor=cue['giver'],side=cue['giverHand'],jointCount=len(joints),
                  bendIncrease=notes['increases']['bend'],tradeoffs=notes,peaks=peaks,speed=speed,
                  joints=joints,data=detail)
    save(out/(name+'collar.json'),result)
    print(k,result['mode'],changed,'bend+',result['bendIncrease']['peak'],result['bendIncrease']['ticks'])
    print('changes',peaks['change'])
    print('elbow dps',[(label,v['elbowRelativeStep']) for label,v in speed.items()])
    if current:
        print('errors',peaks['error'])
        need(all(v.max()<.002 for v in error.values()),'mismatch beyond 0.002 mm or degree')
        for field in ('wristMm','wristDeg','otherMm','otherDeg','receiverMm','receiverDeg',
                      'fingersMm','fingersDeg','clavicleMm','palmMm'):
            need(changes[field].max()<.002,('unintended change',field))
        outside = np.array([t not in changed for t in range(n)])
        need(all(v[outside].max()<.002 for v in changes.values()),'unexpected pose outside plan')
    return dict(case=k,mode=result['mode'],bindings=proofs,sha=sha(out/(name+'collar.json')),
                changed=changed,excess=notes['excess'],bendIncrease=result['bendIncrease']['peak'])


if __name__=='__main__':
    old,plans,*extra = [Path(v).resolve(strict=True) for v in sys.argv[1:]]
    need(len(extra)<=1 and all(len(read(v/'receipt.json'))==2 for v in [old,*extra]),'missing receipt')
    area = old.parents[1]/'collarcheck'
    area.mkdir(exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix='native-' if extra else 'dry-',dir=area))
    print(out,flush=True)
    save(out/'summary.json',[report(old,plans,k,out,*extra) for k in '01'])
