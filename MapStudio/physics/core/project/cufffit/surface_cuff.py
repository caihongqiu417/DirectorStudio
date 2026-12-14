"""Read both real hands and sleeve surfaces and verify triangle pair predictions."""
from probe import (np, Path, sys, inputs, controls, read, sha, need, save, length, tempfile,
                   check_source, calibration, added, pairs)
from seam import arm_faces, triangles, frames
from validate import identify
from native_cuff import check_pack
from search import pose


def active_surfaces(root,folder,k,slot,receipt,cap):
    need(cap['file']==k+'.arms.gz','wrong arm path')
    arms = arm_faces(folder/cap['file'],cap,slot)
    for t,f in frames(root,k,folder,receipt['copy']):
        if not cap['first']<=t<=cap['last']:
            continue
        tick,x,left = next(arms)
        need(tick==t,'arm time')
        right = [name for name,n,_ in f.groups[slot][2] for _ in range(n)]
        yield tick,np.concatenate((x,triangles(f,slot))),(np.array(left),np.array(right))
    need(next(arms,None) is None,'extra arm frames')


def channels(root,prior,host,k,old,signed,expected,source,new,forecast,cal):
    slot = controls(root,k)[3][0]
    result = []
    for c in range(4):
        ref = expected['channels'][c]
        need(c==ref['slot'],'bad reference slot')
        rows = []
        a = active_surfaces(root,prior,k,c,old,source)
        b = active_surfaces(root,host,k,c,signed,new)
        for (t,x,labels),(u,y,other),record in zip(a,b,ref['frames'],strict=True):
            need(t==u==record['tick'] and x.shape==y.shape and all(np.array_equal(i,j)
                 for i,j in zip(labels,other)),'surface sequence mismatch')
            n = len(labels[0])
            material = record['ex3']
            displacement = length(y-x)*1000.
            r = dict(tick=t,ex2=record['ex2'],ex3=material,estimate=record['estimate'],
                     armMm=float(displacement[:n].max()),handMm=float(displacement[n:].max()))
            protected = 'createdVs3' not in record
            if protected and np.array_equal(x,y):
                # Both arrays match the reference scan exactly, including
                # topology, materials and every vertex in both regions.
                r.update(measured=material,identical=True,created=0,removed=0,pairDifference=0)
            else:
                m0,i0 = identify(x,n,labels)
                m1,i1 = identify(y,n,labels)
                need(m0==material,'reference count mismatch')
                proposed = i0-set(map(tuple,record.get('removedFacePairsVs3',[])))
                proposed.update(map(tuple,record.get('newFacePairsVs3',[])))
                r.update(measured=m1,identical=False,created=len(i1-i0),removed=len(i0-i1),
                         pairDifference=len(proposed^i1),onlyEstimated=sorted(proposed-i1),
                         onlyMeasured=sorted(i1-proposed))
                if not protected:
                    need(c==slot and n==cal.count,'different arm')
                    guess = x+(forecast[t]@cal.coeff).T.reshape(x.shape)
                    errors = length(guess-y)*1000.
                    broad = list(pairs(y[:n],y[n:],0.))
                    ia,ib = [np.concatenate(z) for z in zip(*broad)]
                    r.update(nearErrorMm=float(max(errors[ia].max(),errors[ib+n].max())),
                             handErrorMm=float(errors[n:].max()),allErrorMm=float(errors.max()))
                else:
                    need(displacement.max()<.002,'protected surface changed')
            rows.append(r)
        hits = {label:sum(sum(r[label].values()) for r in rows)
                for label in ('ex2','ex3','estimate','measured')}
        metrics = dict(slot=c,totals=hits,frames=rows,
                       newOverEx2=sum(added(r['measured'],r['ex2']) for r in rows),
                       newOverEx3=sum(added(r['measured'],r['ex3']) for r in rows),
                       created=sum(r['created'] for r in rows),removed=sum(r['removed'] for r in rows),
                       pairDifferences=sum(r['pairDifference'] for r in rows),
                       mismatch=[r['tick'] for r in rows if r['estimate']!=r['measured']],
                       same=sum(r['identical'] for r in rows),armMm=max(r['armMm'] for r in rows),
                       handMm=max(r['handMm'] for r in rows),
                       nearErrorMm=max(r.get('nearErrorMm',0.) for r in rows))
        print(k,{field:v for field,v in metrics.items() if field!='frames'},flush=True)
        result.append(metrics)
    return result


def check(root,trial,history,host,native,out,k):
    _,prior,_,report,m,_ = inputs(root,k)
    signed = check_source(host,k,sha(host/(k+'.directorpack')))
    cue,angles,proof = check_pack(prior,host,trial,k)
    ref, = [r for r in read(history/'summary.json') if r['case']==k]
    audit, = [r for r in read(native/'summary.json') if r['case']==k]
    file = history/(k+'.wrist.json')
    need(sha(file)==ref['audit'] and ref['source']==proof['target']==audit['target'] and
         audit['sha']==sha(native/(k+'.native.json')) and audit['copy']==signed['copy'] and
         read(native/(k+'.native.json'))['actual']==signed,'different readback')
    expected = read(file)
    old = report['ex3']
    need(expected['copy']==old['copy']==audit['ex3'],'wrong EX3 baseline')
    caps = read(host/'covers.json')
    source, = [r for r in caps if r['file']=='parent/'+k+'.arms.gz']
    new, = [r for r in caps if r['file']==k+'.arms.gz']
    need(source['sha']==sha(host/source['file']),'unverified parent')
    source = dict(source,file=k+'.arms.gz')
    need(source in read(prior/'covers.json'),'sampling window does not match')
    cal = calibration(root,k)
    shift = pose(m,angles).lower.as_matrix()-m.lower.as_matrix()
    results = channels(root,prior,host,k,old,signed,expected,source,new,shift,cal)
    item = out/(k+'.cuff.json')
    save(item,dict(schema='cine/cuff-surface@1',ex3=old,source=source,actual=signed,arms=new,
                   plan=proof['target'],native=audit['sha'],estimate=ref['audit'],channels=results))
    need(all(not (r['newOverEx2'] or r['newOverEx3'] or r['mismatch']) for r in results),
         'actual strict counts differ from forecast or rose')
    return dict(case=k,sha=sha(item),plan=proof['target'],copy=signed['copy'],native=audit['sha'])


if __name__=='__main__':
    root,trial,history,host,native = [Path(p).resolve(strict=True) for p in sys.argv[1:]]
    need(len(read(host/'receipt.json'))==2 and len(read(host/'covers.json'))==4,'missing capture')
    out = Path(tempfile.mkdtemp(prefix='surface-',dir=root/'cufffit'))
    print(out,flush=True)
    save(out/'summary.json',[check(root,trial,history,host,native,out,k) for k in '01'])
