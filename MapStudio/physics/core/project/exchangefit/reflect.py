"""Reverse the full stream, exchange actor slots, reflect the hands and relocate."""
import struct, json, subprocess
from samples import (frames, controls, translate, Path, tempfile, sys, np, sha, read, save, vec, need)
from measure import tool, DOTNET
from review import offsets
from solve import check_source

ORDER = [3, 2, 1, 0, 4]
SHIFT = np.array([1.5, .25, -2.])


def transform(v):
    return v[..., [2,1,0]]


def record(host, fit, k, root, verify, out, env):
    name = k+'.'
    doc, cue, original, slots, copyid, _ = controls(root,k)
    source = check_source(host, k, copyid)
    target = fit/(name+'target.json')
    measured = read(verify/(name+'scan.json'))
    need(measured['target'] == sha(target) and measured['mode'] == 'forecast' and
         measured['source'] == source and not measured['flags'], 'wrong reference')
    states = read(host/(name+'states.json'))['states']
    n = len(states)
    delta = offsets(read(target), n, cue['frame'])
    labels = []
    with (host/(name+'digits.bin')).open('rb') as f:
        for i in range(4):
            head = f.read(4)
            labels.append(head+f.read(struct.unpack('<i',head)[0]))
        need(not f.read(1), 'extra labels')
    digits = out/(name+'mirror.bin')
    with digits.open('xb') as f:
        for i in ORDER[:4]:
            f.write(labels[i])
    projected = []
    for i,state in enumerate(reversed(states)):
        pads = [state['pads'][j] for j in ORDER[:4]]
        for j, pad in enumerate(pads):
            d = delta[n-i-1, slots.index(ORDER[j])] if ORDER[j] in slots else np.zeros(3)
            for key in ['point','rendered']:
                pad[key] = dict(zip('xyz', (transform(vec(pad[key])+d)+SHIFT).tolist()))
        projected.append(dict(row=dict(tick=i), pads=pads))
    new_state = out/(name+'mirror.json')
    save(new_state, dict(states=projected))
    stream = list(frames(root,k,host))
    report = []
    with subprocess.Popen([DOTNET/'dotnet.exe',out/'measure.dll',new_state,digits], env=env, cwd=out,
                          stdin=subprocess.PIPE,stdout=subprocess.PIPE) as proc:
        try:
            for i,(t,frame) in enumerate(reversed(stream)):
                for slot in range(5):
                    for material,count,off in frame.groups[slot][2]:
                        p = np.frombuffer(frame.raw,'<f4',count=count*9,offset=off).reshape(-1,3,3)
                        # Swap winding as well as coordinates.
                        p[:] = transform(p[:,::-1,:].astype(float)) + SHIFT
                    if slot in slots:
                        translate(frame,slot,transform(delta[t,slots.index(slot)]))
                data = struct.pack('<i',i) + b''.join(frame.raw[frame.groups[j][0]:frame.groups[j][1]]
                                                      for j in ORDER)
                proc.stdin.write(struct.pack('<i',len(data))+data)
                proc.stdin.flush()
                got = json.loads(proc.stdout.readline())
                need(got['tick']==i and len(got['closest'])==10,'incomplete mirror')
                old = measured['rows'][t]
                distances = {(p['a'],p['b']):p['mm'] for p in old['pairs']}
                error = max(abs(p['mm'] - distances[tuple(sorted((ORDER[p['a']],ORDER[p['b']])))])
                            for p in got['closest'])
                report.append(dict(reversed=i,source=t,pairs=len(got['closest']),errorMm=error,
                                   minMm=min(p['mm'] for p in got['closest']),flags=len(got['flags'])))
            proc.stdin.close()
            need(proc.wait()==0,'mirror stream failed')
        except BaseException:
            proc.kill()
            raise
    result = dict(copy=copyid,target=sha(target),reference=sha(verify/(name+'scan.json')),
                  samples=n,totalPairs=sum(v['pairs'] for v in report),
                  maximumMm=max(v['errorMm'] for v in report),minimumMm=min(v['minMm'] for v in report),
                  flags=sum(v['flags'] for v in report))
    save(out/(name+'reflect.json'),dict(**result,rows=report))
    print(k,result,flush=True)
    need(result['flags']==0 and result['maximumMm']<.001 and result['minimumMm']>0,'mirror failed')


if __name__ == '__main__':
    root, host, fit, verify = [Path(v).resolve(strict=True) for v in sys.argv[1:]]
    out = Path(tempfile.mkdtemp(prefix='mirror-',dir=root/'exchangefit'))
    print(out,flush=True)
    env = tool(out)
    for k in '01':
        record(host,fit,k,root,verify,out,env)
