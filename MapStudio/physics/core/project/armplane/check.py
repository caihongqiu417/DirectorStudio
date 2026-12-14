"""Independent rigid checks, original/third comparison and mirrored replay."""
from fit import (Path, sys, np, Rotation, tempfile, Giver, sha, load, save, read, need,
                 unit, angle, length, step, pose, solve, measure, peaks, theory)


def validate(record,expected,count):
    need(record['copy']==expected,'wrong input package')
    frames = record['frames']
    need(len(frames)==count,'wrong duration')
    for t,row in enumerate(frames):
        need(row['tick']==t and type(row['radians']) in (float,int)
             and np.isfinite(row['radians']) and abs(row['radians'])<=np.pi,'wrong tick or radians')
    angles = np.array([v['radians'] for v in frames])
    need(angles[0]==angles[-1]==0,'endpoint')
    return angles


def mirror(world,cue):
    """Swap handedness and move both actors. No edits to the captured file."""
    hand = 'Right' if cue['giverHand']=='Left' else 'Left'
    recast = dict(cue,giverHand=hand)
    flip = np.array([-1.,1.,1.])
    shift = np.array([1.3,-.6,2.1])
    data = []
    for frame in world['frames']:
        actors = []
        for actor in frame['actors'][::-1]:
            joints = []
            for j in actor['joints']:
                name = j['name']
                side = next((s for s in ['Left','Right'] if name.startswith(s)),None)
                if side:
                    name = ('Left' if side=='Right' else 'Right')+name[len(side):]
                v = np.array([j['position'][axis] for axis in 'xyz'])*flip+shift
                r = np.array([j['rotation'][axis] for axis in 'xyzw'])*[1,-1,-1,1]
                joints.append(dict(name=name,position=dict(zip('xyz',v)),rotation=dict(zip('xyzw',r))))
            actors.append(dict(id=actor['id'],joints=joints))
        data.append(dict(actors=actors))
    return Giver(dict(frames=data),recast,slice(None)),flip,shift*1000


def check_model(model,theta):
    e,upper,lower = pose(model,theta)
    # Independent axis-angle construction. Rotating the upper-arm quaternion
    # directly around the shoulder-wrist axis would introduce extra roll.
    swing = Rotation.from_rotvec(unit(model.c-model.a)*theta[:,None])
    ideal = model.a+swing.apply(model.b-model.a)
    mapped = model.a+(upper*model.upper.inv()).apply(model.b-model.a)
    reconstructed = mapped+(lower*model.lower.inv()).apply(model.c-model.b)
    result = dict(axisMm=float(length(e-ideal).max()),
                  wristMm=float(length(reconstructed-model.c).max()),
                  elbowMm=float(length(mapped-e).max()),
                  upperArmMm=float(abs(length(e-model.a)-model.r).max()),
                  forearmMm=float(abs(length(model.c-e)-model.s).max()))
    need(max(result.values())<1e-7,'arm geometry changed')
    return result


def local(model,theta):
    e,upper,lower = pose(model,theta)
    angles = angle(e-model.a,model.c-e)
    change = step(upper.inv()*lower)
    lower_bound = abs(np.diff(angles))
    return dict(fold=angles.tolist(),elbowLocalStep=change.tolist(),
                maximumLocalStep=float(change.max()),tick=int(change.argmax()+1),
                maximumFoldChange=float(lower_bound.max()),at=int(lower_bound.argmax()+1))


def run(root,original,plan,host,proposals,k,out):
    doc,cue,source,receipt,base,model = load(root,original,plan,host,k)
    n = len(model.a)
    target = proposals/(k+'.pole.json')
    metadata = read(proposals/(k+'.analysis.json'))
    need(metadata['source']==source and metadata['capture']==receipt and metadata['target']==sha(target),
         'changed input or target')
    theta = validate(read(target),receipt['copy'],n)
    data = measure(model,theta)
    original_angles = measure(model,np.zeros(n))
    need(np.max(data['bend']-original_angles['bend'])<1e-6,'new bend')
    need(data['elbowMm'].max()<metadata['cap']*min(model.r.min(),model.s.min())+.002,'elbow budget')
    for key in data:
        need(np.max(abs(data[key]-metadata['series']['preview'][key]))<1e-7,'wrong forecast')
        if 'Step' in key or 'Second' in key:
            need(data[key].max()<=original_angles[key].max()+1e-5,('new motion peak',key))
    actual = solve(model,doc['fps'],metadata['cap'])
    need(np.max(abs(actual-theta))<1e-6,'cannot reproduce')
    err = check_model(model,theta)
    world = read(host/(k+'.world.json'))
    mirrored,flip,shift = mirror(world,cue)
    elbow = pose(model,theta)[0]
    transformed = elbow*flip+shift
    mirror_error = length(transformed-pose(mirrored,-theta)[0]).max()
    inverse = Giver(world,cue,slice(None,None,-1))
    reverse_error = length(elbow-pose(inverse,theta[::-1])[0][::-1]).max()
    need(max(mirror_error,reverse_error)<1e-6,'replay mismatch')
    independent = solve(mirrored,doc['fps'],metadata['cap'])
    reverse = solve(inverse,doc['fps'],metadata['cap'])
    err.update(mirrorReplayMm=float(mirror_error),reverseReplayMm=float(reverse_error),
               mirrorRefitMm=float(length(transformed-pose(mirrored,independent)[0]).max()),
               reverseRefitMm=float(length(elbow-pose(inverse,reverse)[0][::-1]).max()))
    # Quantify the effect of the elbow plane separately from the changes
    # between the original capture and the third, already wrist-fitted take.
    correction = dict(armplaneFromOriginal=float(length(elbow-base.b).max()),
                      thirdFromOriginal=float(length(model.b-base.b).max()),
                      armplaneFromThird=float(length(elbow-model.b).max()))
    zero = np.zeros(n)
    groups = dict(original=local(base,zero),third=local(model,zero),preview=local(model,theta))
    need(abs(groups['preview']['maximumFoldChange']-groups['third']['maximumFoldChange'])<1e-6,
         'fixed shoulder/wrist fold changed')
    transfer = cue['frame']
    summary = dict(geometry=err,copy=receipt['copy'],target=sha(target),correctionMm=correction,local=groups,
                   transfer=transfer,minimumBendAtTransfer=float(theory(model)[1][transfer]),
                   actualBendAtTransfer=float(data['bend'][transfer]))
    save(out/(k+'.check.json'),summary)
    print(k,err,correction,groups['preview']['maximumLocalStep'],flush=True)


if __name__=='__main__':
    root,original,plan,host,*candidates = [Path(a).resolve(strict=True) for a in sys.argv[1:]]
    need(candidates,'missing pole track')
    for proposals in candidates:
        out = Path(tempfile.mkdtemp(prefix='check-',dir=root/'armplane'))
        print(proposals.name,out,flush=True)
        for k in '01':
            run(root,original,plan,host,proposals,k,out)
