"""Independently re-read EX1 and project both measured meshes along the wrist path."""
import hashlib
import json
import zipfile
from route import (np, Rotation, read_pair, save, read, sha, Path, tempfile, sys, vector, arm,
                   Frame, norm, angle, need, gzip, build, oracle, segment)
from diagnose import turns


def read_track(directory,item,doc,proof):
    k = item['case']
    file = directory/(k+'.directorpack')
    need(sha(file)==item['signature'],'changed trial package')
    project = json.loads(zipfile.ZipFile(file).read('project.director'))
    cue, = project['handoffs']
    tag,token,raw = cue['holdTrack'].split('.',2)
    need(tag=='EX1' and hashlib.sha256(raw.encode()).hexdigest()==token==item['token'],'changed track')
    cue['holdTrack'] = ''
    need(doc==project,'edited outside holdTrack')
    track = json.loads(raw)
    target_path = directory/(k+'.target.json')
    plan = read(target_path)
    need(track['plan']==sha(target_path)==item['plan'] and plan['method']=='endpoints@1','wrong plan')
    need(track['source']==plan['copy']==proof['copy'] and
         track['world']==plan['world']==proof['files']['world.json'] and
         track['states']==plan['states']==proof['files']['states.json'],'wrong base pose')
    keys = {v['tick']:v for v in track['keys']}
    need(list(keys)==item['changed'] and len(keys)==len(track['keys']),'changed timing')
    return plan,keys


def positions(p):
    return vector(p)*[-1000.,1000.,1000.]


def rot(q):
    return Rotation.from_quat([q['x'],-q['y'],-q['z'],q['w']])


def apply(rig,cue,role,part,keys,plan,goals):
    (a,u),(b,l),(w,h) = arm(rig,cue,role)
    e,p = b.copy(),w.copy()
    up,low = u.as_quat(),l.as_quat()
    errors = []
    lo,hi = plan['windows'][role]
    for tick in range(len(a)):
        row = goals[tick]
        need(row['tick']==plan['frames'][tick]['tick']==tick,'wrong tick')
        q = row[role]
        requested = np.array(q['goal'])*1000
        need(norm(w[tick]-np.array(q['trial'])*1000)<1e-8 and
             norm(w[tick]+np.array(plan['frames'][tick][role+'Delta'])*1000-requested)<1e-8,
             'wrong reference or offset')
        key = keys.get(tick,{}).get(part,{})
        need(bool(key.get('active'))==(lo<tick<hi),'changed keys')
        if key.get('active'):
            for name,points,angles in [('a',a,u),('b',b,l),('c',w,h)]:
                need(norm(positions(key[name])-points[tick])<.01 and
                     turns(rot(key['q'+name]),angles[tick])<1e-5,'mismatched inputs')
            upper,lower = rot(key['nextAq']),rot(key['nextBq'])
            up[tick],low[tick] = upper.as_quat(),lower.as_quat()
            e[tick] = a[tick]+(upper*u[tick].inv()).apply(b[tick]-a[tick])
            p[tick] = e[tick]+(lower*l[tick].inv()).apply(w[tick]-b[tick])
            errors.extend([norm(positions(key['nextB'])-e[tick]),norm(positions(key['nextC'])-p[tick])])
        errors.append(norm(p[tick]-requested))
    need(max(errors)<.01,'FK validation')
    return ((a,Rotation.from_quat(up)),(e,Rotation.from_quat(low)),(p,h)),float(max(errors))


def measure(chain,finger,window):
    (a,u),(b,l),(w,h) = chain
    def jumps(v):
        return np.r_[0.,norm(np.diff(v,axis=0))]
    def velocity(q):
        return np.r_[0.,turns(q[1:],q[:-1])]
    axis = w-a
    off = b-a
    pole = off-axis*((axis*off).sum(1)/(axis*axis).sum(1))[:,None]
    rows = dict(wristMm=jumps(w),elbowMm=jumps(b),upperDeg=velocity(u),forearmDeg=velocity(l),
                handWorldDeg=velocity(h),wristDeg=velocity(l.inv()*h),elbowDeg=velocity(u.inv()*l),
                bendDeg=angle(w-b,finger),poleDeg=np.r_[0.,angle(pole[:-1],pole[1:])])
    def peak(values,lo,hi):
        i = int(np.argmax(values[lo:hi+1]))+lo
        return dict(tick=i,value=float(values[i]))
    lo,hi = window
    return dict(full={k:peak(v,0,len(v)-1) for k,v in rows.items()},
                span={k:peak(v,lo+(k!='bendDeg'),hi) for k,v in rows.items()},
                rows={k:v.tolist() for k,v in rows.items()})


def sweep(data,slot,path,window,out,env):
    lo,hi = window
    results = {}
    move = path[lo:hi+1]
    for other in range(4):
        if other==slot:
            continue
        with oracle(out,segment(data[lo:hi+1],[slot,other,4]),env) as collides:
            flags = collides(np.arange(hi-lo),move[:-1],move[1:])
            results[str(other)] = (np.flatnonzero(flags)+lo).tolist()
    return results


def inspect(root,directory,manifest,item,out,env):
    k = item['case']
    doc,rigs,states,hosts,proof,report = read_pair(root,k)
    cue, = doc['handoffs']
    plan,keys = read_track(directory,item,doc,proof['full'])
    ref = directory.parent/manifest['targets']
    need(sha(ref/'report.json')==manifest['digest'],'changed goals')
    initial, = [v for v in read(ref/'report.json')['records'] if v['case']==k]
    detail = ref/(k+'.wrist.json')
    need(sha(detail)==initial['wrist'],'changed wrist data')
    goals = read(detail)['frames']
    result = dict(test='offline',case=k,signature=item['signature'],roles={},remaining={})
    for role,part in [('giver','give'),('receiver','take')]:
        stable,err = apply(rigs[1],cue,role,part,keys,plan,goals)
        window = plan['windows'][role]
        slot, = [i for i,h in enumerate(states[1][0]['row']['hands'])
                 if (h['actor'],h['hand'])==(cue[role],cue[role+'Hand'])]
        original = arm(rigs[1],cue,role)
        finger = rigs[1][cue[role],cue[role+'Hand']+'Middle1'][0]-original[2][0]
        data = result['roles'][role] = dict(window=window,slot=slot,FKmm=err,
            stable=measure(stable,finger,window),plainGoal=initial['stats'][role]['forecast'])
        for i,label in [(1,'trial'),(2,'fade')]:
            arm_pose = arm(rigs[i],cue,role)
            data[label] = measure(arm_pose,finger,window)
            with gzip.open(hosts[i-1]/(k+'.mesh.gz')) as stream:
                frames = [Frame(stream,t) for t in range(doc['duration'])]
                need(not stream.read(1) and all(v.sha==row['geometry'] for v,row in zip(frames,states[i])),
                     'unknown mesh')
            path = stable[2][0]-arm_pose[2][0]
            data[label]['sweepHitOrUnresolved'] = sweep(frames,slot,path,window,out,env)
            del frames
        metrics = data['stable']['span']
        print(k,role,'span',[(n,round(x['value'],2)) for n,x in metrics.items()],
              'sweeps',[data[q]['sweepHitOrUnresolved'] for q in ['trial','fade']],flush=True)
        for row in report['rows']:
            t = row['tick']
            if (t<cue['frame'])!=(role=='giver'):
                continue
            count = row['hits'].get(str(slot)+'-4',{}).get('cross',0)
            if count:
                result['remaining'].setdefault(role,[]).append([t,count])
    file = out/(k+'.audit.json')
    save(file,result)
    return dict(case=k,audit=sha(file),signature=item['signature'])


if __name__=='__main__':
    root = Path(sys.argv[1]).resolve(strict=True)
    name,digest = sys.argv[2:] or ('stable-gJLeJA','0bba9f2cba0b42654a47bdc42e530f2e15d2527ab5ea895b289299b1aac8c122')
    folder = (root/'fadewrist'/name).resolve(strict=True)
    need(folder.parent==root/'fadewrist' and sha(folder/'report.json')==digest,'wrong build')
    manifest = read(folder/'report.json')
    out = Path(tempfile.mkdtemp(prefix='audit-',dir=folder.parent))
    print(out,flush=True)
    env = build(out)
    save(out/'summary.json',[inspect(root,folder,manifest,row,out,env) for row in manifest['records']])
