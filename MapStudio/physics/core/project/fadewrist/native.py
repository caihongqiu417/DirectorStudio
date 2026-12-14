"""Check the signed Player replay against the offline EX1 prediction."""
from audit import (np, read, save, Path, tempfile, sys, read_pair, sha, need, read_track,
                   measure, sweep, apply, build, norm, turns, arm, gzip, Frame)
from diagnose import check_source, unpack, triangles, observation


def examine(root,folder,manifest,item,host,out,env):
    k = item['case']
    doc,rigs,states,folders,proof,_ = read_pair(root,k)
    c, = doc['handoffs']
    n = doc['duration']
    need(item['signature']==sha(host/(k+'.directorpack')),'wrong package')
    receipt = check_source(host,k,item['signature'])
    new = unpack(read(host/(k+'.world.json')),n)
    rows = read(host/(k+'.states.json'))['states']
    need(len(rows)==n and receipt['duration']==n,'incomplete')
    plan,keys = read_track(folder,item,doc,proof['full'])
    ref = folder.parent/manifest['targets']
    need(sha(ref/'report.json')==manifest['digest'],'wrong predictions')
    record, = [r for r in read(ref/'report.json')['records'] if r['case']==k]
    detail = ref/(k+'.wrist.json')
    need(sha(detail)==record['wrist'],'changed wrist path')
    goals = read(detail)['frames']
    with gzip.open(host/(k+'.mesh.gz')) as f:
        frames = [Frame(f,t) for t in range(n)]
        need(not f.read(1) and all(g.sha==r['geometry'] for g,r in zip(frames,rows)),'mesh order')
    result = dict(case=k,receipt=receipt,roles={},unchangedHands=0,unchangedProp=0)
    slots = {}
    for role,part in [('giver','give'),('receiver','take')]:
        slot, = [s for s,h in enumerate(rows[0]['row']['hands'])
                 if (h['actor'],h['hand'])==(c[role],c[role+'Hand'])]
        slots[part] = slot
        original = arm(rigs[1],c,role)
        expected,_ = apply(rigs[1],c,role,part,keys,plan,goals)
        actual = arm(new,c,role)
        error = {}
        for name,(x,u),(y,v) in zip(['upper','forearm','wrist'],expected,actual):
            error[name+'Mm'] = float(norm(x-y).max())
            error[name+'Deg'] = float(turns(u,v).max())
        need(max(error.values())<.01,'pose not reached')
        lo,hi = plan['windows'][role]
        def finger(rig):
            return rig[c[role],c[role+'Hand']+'Middle1'][0]-arm(rig,c,role)[2][0]
        forecast = measure(expected,finger(rigs[1]),[lo,hi])
        metrics = measure(actual,finger(new),[lo,hi])
        delta = {key:float(np.max(abs(np.array(values)-forecast['rows'][key])))
                 for key,values in metrics['rows'].items()}
        hits = sweep(frames,slot,np.zeros((n,3)),[lo,hi],out,env)
        surface = [dict(tick=t,**observation(triangles(frames[t],slot),triangles(frames[t],4)))
                   for t in range(lo,hi+1)]
        result['roles'][role] = dict(slot=slot,window=[lo,hi],maxError=error,metrics=metrics,
            errorByMetric=delta,sweepHitOrUnresolved=hits,surface=surface)
        print(k,role,error,hits,'span',[(q,round(w['value'],3)) for q,w in metrics['span'].items()],
              'surface',[(q['tick'],q['pairs']) for q in surface],flush=True)
    differences = []
    with gzip.open(folders[0]/(k+'.mesh.gz')) as stream:
        for t,row in enumerate(rows):
            old = Frame(stream,t)
            prior = states[1][t]
            need(old.sha==prior['geometry'] and row['row']['tick']==t,'changed base mesh')
            need(all(row['row'][s]==prior['row'][s] for s in ['owner','position','rotation','scale']),
                 'changed prop')
            need(np.array_equal(triangles(old,4),triangles(frames[t],4)),'object surface')
            result['unchangedProp'] += 1
            active = {slots[p] for p in slots if keys.get(t,{}).get(p,{}).get('active')}
            for s in range(4):
                before,after = triangles(old,s),triangles(frames[t],s)
                if s in active:
                    role = 'giver' if s==slots['give'] else 'receiver'
                    d = goals[t][role]['trialDelta']
                    differences.append(float(norm(after-before-d).max()*1000))
                else:
                    need(np.array_equal(before,after),'changed other hand')
                    result['unchangedHands'] += 1
    result['meshTranslationPeakMm'] = max(differences)
    print('unchanged hands and prop',result['unchangedHands'],result['unchangedProp'],
          'skin vs translation mm',result['meshTranslationPeakMm'])
    file = out/(k+'.native.json')
    save(file,result)
    return dict(case=k,sha=sha(file))


if __name__=='__main__':
    root = Path(sys.argv[1]).resolve(strict=True)
    area = root/'fadewrist'
    folder = area/'stable-gJLeJA'
    host = root/'castpath/host-faq5kx7c'
    need(sha(host/'receipt.json')=='6c357a31fcc354befeca62dd8c8579c03d46ac76d421f262134db9c66ff4f06c',
         'wrong host')
    need(sha(folder/'report.json')=='0bba9f2cba0b42654a47bdc42e530f2e15d2527ab5ea895b289299b1aac8c122',
         'wrong build')
    manifest = read(folder/'report.json')
    out = Path(tempfile.mkdtemp(prefix='native-',dir=area))
    print(out,flush=True)
    env = build(out)
    save(out/'summary.json',[examine(root,folder,manifest,item,host,out,env) for item in manifest['records']])
