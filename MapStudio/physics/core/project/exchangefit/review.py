"""Full four-hand/prop scan for baseline, rigid forecast or native IK output."""
import subprocess
import json, struct, copy, hashlib, zipfile
from solve import (sys, Path, HERE, read, sha, save, controls, frames, need, vec,
                   np, check_source, tempfile)
from measure import tool, DOTNET
from samples import translate
from scipy.spatial.transform import Rotation


def qturn(a, b):
    def q(v):
        return Rotation.from_quat([v[key] for key in 'xyzw'])
    return float(np.degrees((q(a).inv()*q(b)).magnitude()))


def pose_errors(host, current, name, angles):
    """Compare shoulder, elbow and wrist with world-space host results."""
    base = read(host/(name+'.world.json'))['frames']
    observed = read(current/(name+'.world.json'))['frames']
    maximum = dict(armDegrees=0.,elbowMm=0.,handMm=0.,boneLengthMm=0.)
    for role, item in angles.items():
        def parts(row):
            actor, = [a for a in row['actors'] if a['id']==item['id']]
            joints = {j['name']: j for j in actor['joints']}
            return [joints[item['side']+part] for part in ['UpperArm','Forearm','Hand']]
        for expected, source, after in zip(item['stats'],base,observed,strict=True):
            old, new = parts(source), parts(after)
            for a,b,degrees in zip(old,new,expected['degrees'],strict=True):
                maximum['armDegrees'] = max(maximum['armDegrees'],
                    abs(qturn(a['rotation'],b['rotation'])-degrees))
            for i,key in [(1,'elbow'),(2,'hand')]:
                got = vec(new[i]['position'])*[-1,1,1]
                maximum[key+'Mm'] = max(maximum[key+'Mm'], float(np.linalg.norm(got-expected[key])*1000))
                def length(p):
                    return np.linalg.norm(vec(p[i]['position'])-vec(p[i-1]['position']))
                maximum['boneLengthMm'] = max(maximum['boneLengthMm'],float(abs(length(old)-length(new))*1000))
    return maximum


def offsets(plan, n, transfer):
    need(len(plan['frames']) == n, 'clip length')
    series = []
    for t, row in enumerate(plan['frames']):
        value = np.array([row[j+'Delta'] for j in ['giver','receiver']], float)
        need(row['tick'] == t and value.shape == (2,3) and np.isfinite(value).all()
             and np.linalg.norm(value,axis=1).max() < .15, 'bad offset')
        if t == transfer:
            need(not value.any(), 'transfer changed')
        series.append(value)
    return np.array(series)


def native_source(current, k, source, target, original):
    pack = current/(k+'.directorpack')
    with zipfile.ZipFile(pack) as z:
        doc = json.loads(z.read('project.director'))
    cue, = doc['handoffs']
    text = cue.pop('holdTrack')
    need(text.startswith('EX1.') and text[68] == '.' and
         hashlib.sha256(text[69:].encode()).hexdigest() == text[4:68], 'bad pose hash')
    track = json.loads(text[69:])
    original = copy.deepcopy(original)
    original['handoffs'][0].pop('holdTrack', None)
    need(doc == original and track['schema'] == 'cine/exchange@1'
         and track['source'] == source['copy'] and track['plan'] == sha(target)
         and track['world'] == source['files']['world.json']
         and track['states'] == source['files']['states.json'], 'unexpected native project')
    return sha(pack)


def scan(root, host, fit, out, env, k, current=None):
    doc, cue, rows, slots, copyid, _ = controls(root, k)
    source = check_source(host, k, copyid)
    actual = current or host
    mode = 'native' if current else 'forecast'
    before = read(host/(k+'.states.json'))['states']
    state = read(actual/(k+'.states.json'))['states']
    target = fit/(k+'.target.json')
    if current:
        need(sha(current/(k+'.digits.bin')) == source['files']['digits.bin'], 'topology mismatch')
        checked = native_source(current, k, source, target, doc)
        check_source(current, k, checked)
        need(read(current/(k+'.world.json'))['checkedReverse']==len(rows), 'missing reverse')
    else:
        checked = copyid
    plan, meta = read(target), read(fit/(k+'.plan.json'))
    need(meta['source'] == source and plan['copy'] == copyid and sha(target) == meta['target'], 'bad source')
    correction = offsets(plan, len(state), cue['frame'])
    angles = json.loads(subprocess.check_output(['node', HERE/'angles.mjs', host, fit, k,
                                                   cue['giverHand'], cue['receiverHand']]))
    pose = pose_errors(host,current,k,angles) if current else None
    save(out/(k+'.angles.json'), angles)
    state_path = actual/(k+'.states.json')
    if not current:
        predictions = []
        for t, original in enumerate(state):
            entry = dict(pads=copy.deepcopy(original['pads']),row=dict(tick=t))
            for which, slot in enumerate(slots):
                for field in ['point','rendered']:
                    point = entry['pads'][slot][field]
                    for i, axis in enumerate('xyz'):
                        point[axis] += correction[t,which,i]
            predictions.append(entry)
        state_path = out/(k+'.forecast-pads.json')
        save(state_path, dict(states=predictions))
    lines = []
    with subprocess.Popen([DOTNET/'dotnet.exe',out/'measure.dll',state_path,actual/(k+'.digits.bin')],
                          stdin=subprocess.PIPE, stdout=subprocess.PIPE, env=env, cwd=out) as proc:
        try:
            for t, f in frames(root, k, actual, checked):
                row = state[t]['row']
                need(all(row[field] == rows[t][field] for field in ('owner','position','rotation','scale')),
                     ('prop or ownership changed', t))
                if not current:
                    for i,slot in enumerate(slots):
                        translate(f, slot, correction[t,i])
                proc.stdin.write(struct.pack('<i',len(f.raw))+f.raw)
                proc.stdin.flush()
                result = json.loads(proc.stdout.readline())
                need(result['tick'] == t and len(result['closest']) == 10, 'missing pair')
                hands = [result['hands'][i] for i in slots]
                error, rotation = [], []
                if current:
                    for i, slot in enumerate(slots):
                        moved = vec(row['hands'][slot]['wrist']) - vec(before[t]['row']['hands'][slot]['wrist'])
                        error.append(float(np.linalg.norm(moved-correction[t,i])*1000))
                        rotation.append(qturn(row['hands'][slot]['rotation'],
                                              before[t]['row']['hands'][slot]['rotation']))
                flags = result['flags']
                line = dict(tick=t,geometry=hashlib.sha256(f.raw).hexdigest(),owner=row['owner'],
                            holder=hands[int(t>=cue['frame'])]['skinMm'],giver=hands[0],receiver=hands[1],
                            wristErrorMm=error,wristRotationDeg=rotation,
                            checks=result['checks'],pairs=result['closest'],count=len(flags),
                            unresolved=sum(min(g['start'],g['between'],g['end']) < 0 for g in flags),
                            witnesses=flags[:4])
                lines.append(line)
                if flags or line['holder']>1.5:
                    print(k,t,'alerts since previous',len(flags),'holder',line['holder'],flush=True)
            proc.stdin.close()
            need(proc.wait() == 0, 'scan failed')
        except BaseException:
            proc.kill()
            raise
    info = dict(mode=mode, source=source, copy=checked, target=sha(target), frames=len(lines), poseErrors=pose,
                minimumMm=min(p['mm'] for line in lines for p in line['pairs']),
                peakHoldMm=max(line['holder'] for line in lines),
                flags=sum(r['count'] for r in lines), unresolved=sum(r['unresolved'] for r in lines),
                wristErrorMm=max((v for r in lines for v in r['wristErrorMm']),default=None),
                wristRotationDeg=max((v for r in lines for v in r['wristRotationDeg']),default=None),
                angles={role:item['peak'] for role,item in angles.items()})
    save(out/(k+'.scan.json'), dict(**info, rows=lines))
    print(k,{key:v for key,v in info.items()if key not in ['source','angles']},flush=True)
    return info


if __name__ == '__main__':
    root, host, fit, *extra = [Path(v).resolve(strict=True) for v in sys.argv[1:]]
    where = Path(tempfile.mkdtemp(dir=root/'exchangefit',prefix='native-' if extra else 'check-'))
    print(where,flush=True)
    env = tool(where)
    details = [scan(root,host,fit,where,env,k,*extra) for k in '01']
    save(where/'summary.json', details)
    for result in details:
        need(result['flags']==0 and result['minimumMm']>0 and result['peakHoldMm'] <= 1.5, 'unsafe preview')
