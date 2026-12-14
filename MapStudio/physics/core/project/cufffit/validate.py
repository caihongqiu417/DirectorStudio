"""Compare all four measured wrist interfaces and test held-out prompts."""
import copy
from probe import (np, Rotation, read, save, sha, inputs, actual, pairs, count, contacts, need, controls,
                   Path, unit, sys, tempfile, added, surfaces, calibration)
from search import choose


REFLECT = np.diag([-1.,1.,1.])
CHANGE = Rotation.from_euler('y',37.,degrees=True).as_matrix()@REFLECT
OFFSET = np.array([1.73,-.15,-.98])


def identify(v,split,labels):
    x,y = v[:split],v[split:]
    hits = list(pairs(x,y,0.))
    if not hits:
        return {},set()
    ia,ib = [np.concatenate(ix) for ix in zip(*hits)]
    a,b = count(x,y,ia,ib)
    return contacts(a,b,labels),set(zip(a.tolist(),b.tolist()))


def transformed(m,clav,data,mirror,reverse):
    """Swap side, move both actors or run the same take backwards."""
    q = CHANGE if mirror else np.eye(3)
    sign = -1. if mirror else 1.
    ix = slice(None,None,-1 if reverse else 1)
    model = copy.copy(m)
    for key in ('a','b','c','finger','pole','axis'):
        v = getattr(m,key)[ix]@q.T
        if key in ('a','b','c') and mirror:
            v += OFFSET*1000.
        setattr(model,key,v)
    def transform(r):
        return Rotation.from_matrix(q@r.as_matrix()[ix]@(REFLECT if mirror else np.eye(3)))
    for name in ('upper','lower','wrist'):
        setattr(model,name,transform(getattr(m,name)))
    d = copy.deepcopy(data)
    if mirror:
        need(np.max(abs(np.array(d['grid'])+np.array(d['grid'][::-1])))<1.e-10,'grid not symmetric')
        for row in d['rows']:
            row['estimates'].reverse()
    if reverse:
        for row in d['rows']:
            row['tick'] = len(m.a)-1-row['tick']
        d['rows'].reverse()
    return model,transform(clav),d,sign,ix


def test_path(m,clav,other,angles,fps):
    checks = []
    for mirror,reverse in [(False,False),(True,False),(False,True),(True,True)]:
        model,c,g,sign,ix = transformed(m,clav,other,mirror,reverse)
        result,measured,_ = choose(model,c,g,fps)
        error = abs(result-sign*angles[ix]).max()
        need(error<1.e-7,('angle mismatch',mirror,reverse,error))
        checks.append(dict(otherFit=True,mirrored=mirror,reversed=reverse,errorDegrees=float(error),
                           elbowPeakDps=measured['elbowRelativeStep']['after']*fps))
    return checks


def pilot(root,k,grid,cross,trial):
    old,new,cover,report,m,clav = inputs(root,k)
    control,other = [read(x/(k+'.seam.json')) for x in (grid,cross)]
    data = read(trial/(k+'.forecast.json'))
    file = trial/(k+'.twist.json')
    proposal = read(file)
    need(sha(file)==data['target'] and sha(grid/(k+'.seam.json'))==data['source']
         and data['copy']==control['copy']==proposal['copy']==other['copy']==report['ex3']['copy'],
         'invalid trial')
    need([r['tick'] for r in proposal['frames']]==list(range(len(m.a))),'missing keys')
    angles = np.degrees([[r['upperRadians'],r['forearmRadians']] for r in proposal['frames']])
    need(np.flatnonzero(np.any(angles!=0,axis=1)).tolist()==report['changed'],'support mismatch')
    need(max(abs(choose(m,clav,control,report['fps'])[0]-angles).flat)<1.e-8,'plan cannot be reproduced')
    findings = test_path(m,clav,other,angles,report['fps'])
    sensitivity = [dict(tick=a['tick'],degrees=float(d)) for a,b in zip(control['rows'],other['rows'],strict=True)
                   for d,x,y in zip(control['grid'],a['estimates'],b['estimates'],strict=True) if x!=y]
    print(k,'transforms OK, cross-asset discrepancies',sensitivity,flush=True)
    return angles,dict(case=k,copy=proposal['copy'],prior=control['prior'],plan=sha(file),
                       checks=findings,gridDifferences=sensitivity),data


def forecast(v,split,labels,model,t,angle,delta,ex2,ex3):
    axis = unit(model.c[t]-model.b[t])
    def perturb(sign,source,ax,field):
        q = Rotation.from_rotvec(np.radians(angle)*sign*ax).as_matrix()
        rest = source+field@(q-np.eye(3)).T
        return identify(rest,split,labels)
    result,ids = perturb(1.,v,axis,delta)
    test,reflected = perturb(-1.,v@CHANGE.T+OFFSET,axis@CHANGE.T,delta@CHANGE.T)
    need(test==result and ids==reflected,('reflection geometry mismatch',t))
    return dict(estimate=result,createdVs2=len(ids-ex2),createdVs3=len(ids-ex3),
                removedVs3=len(ex3-ids),reflectedExact=True,
                newFacePairsVs3=sorted(ids-ex3),removedFacePairsVs3=sorted(ex3-ids))


def scan(root,k,grid,cross,trial,out):
    angles,audit,plan = pilot(root,k,grid,cross,trial)
    old,new,cover,report,m,clav = inputs(root,k)
    slot = controls(root,k)[3][0]
    cal = calibration(root,k)
    evidence = {r['tick']:r for r in plan['rows']}
    audit['channels'] = []
    for c in range(4):
        before,after = [actual(cover,k,tag,c) for tag in ('previous','trial')]
        x,y,labels,w = surfaces(root,old,new,cover,k,c)
        split = len(labels[0])
        rows = []
        for j,t in enumerate(range(w.start,w.stop)):
            a,b = x[j],y[j]
            same = np.array_equal(a,b)
            current,i3 = identify(b,split,labels)
            prior,i2 = (current,i3) if same else identify(a,split,labels)
            need(before.get(t,{})==prior and after.get(t,{})==current,('surface check failed',c,t))
            r = dict(tick=t,ex2=prior,ex3=current,measuredNewVs2=len(i3-i2),
                     extra=added(current,prior),sameSurface=same,estimate=current)
            if c==slot and t in evidence:
                d = (m.lower[t].as_matrix()@cal.coeff).T.reshape(b.shape)
                r.update(forecast(b,split,labels,m,t,angles[t,1],d,i2,i3))
                need(r['estimate']==evidence[t]['estimate'],'wrong prediction')
            else:
                need(prior==current,('unmodified surface changed',c,t))
            rows.append(r)
        totals = {key:sum(sum(row[key].values()) for row in rows) for key in ('ex2','ex3','estimate')}
        metrics = dict(slot=c,frames=rows,totals=totals,otherDataChanged=sum(not r['sameSurface'] for r in rows),
                       newVs2=sum(added(r['estimate'],r['ex2']) for r in rows),
                       newVs3=sum(added(r['estimate'],r['ex3']) for r in rows))
        need(metrics['newVs2']==metrics['newVs3']==0,'new material count')
        audit['channels'].append(metrics)
        print(k,c,totals,metrics['otherDataChanged'],[(r['tick'],r['createdVs3'],r['removedVs3'])
              for r in rows if 'createdVs3' in r],flush=True)
        del x,y
    audit['unresolved'] = {}
    for tag,field in [('previous','ex2'),('trial','ex3')]:
        u = read(cover/(k+'-'+tag+'.json'))['checks']['wristJoin']
        need(sum(item['totals'][field] for item in audit['channels'])==u['crossed'],'all-hand sum')
        audit['unresolved'][field] = u['unresolved']
    save(out/(k+'.wrist.json'),audit)
    return dict(case=k,source=audit['plan'],audit=sha(out/(k+'.wrist.json')))


if __name__=='__main__':
    root,grid,cross,trial = [Path(v).resolve(strict=True) for v in sys.argv[1:]]
    out = Path(tempfile.mkdtemp(prefix='check-',dir=root/'cufffit'))
    print(out,flush=True)
    save(out/'summary.json',[scan(root,k,grid,cross,trial,out) for k in '01'])
