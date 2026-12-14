"""Distinguish a change in exact triangle identities from total count changes."""
from probe import (np, Rotation, unit, inputs, calibration, controls, Probe, count, read,
                   surfaces, Path, sys, save, sha, tempfile, need)
from validate import identify
from search import options


def exact_pairs(p,degree):
    r = Rotation.from_rotvec(np.radians(degree)*p.axis).as_matrix()
    points = p.rest+p.arm@(r-np.eye(3)).T
    a,b = count(points[:p.n],points[p.n:],p.a,p.b)
    return set(zip(p.selected[a].tolist(),(p.selected[b+p.n]-p.split).tolist()))


def survey(root,grid,trial,k,out):
    old,new,cover,report,m,clav = inputs(root,k)
    file = trial/(k+'.twist.json')
    plan = read(file)
    data = read(grid/(k+'.seam.json'))
    need(data['copy']==plan['copy']==report['ex3']['copy'] and
         read(trial/(k+'.forecast.json'))['target']==sha(file),'wrong plan')
    slot = controls(root,k)[3][0]
    cal = calibration(root,k)
    x,y,labels,w = surfaces(root,old,new,cover,k,slot)
    rows = []
    for row in data['rows']:
        t = row['tick']
        i = t-w.start
        d = (m.lower[t].as_matrix()@cal.coeff).T.reshape(y[i].shape)
        p = Probe(y[i],cal.count,labels,unit(m.c[t]-m.b[t]),d,cal.err,5.)
        prior = identify(x[i],cal.count,labels)[1]
        actual = identify(y[i],cal.count,labels)[1]
        need(exact_pairs(p,0)==actual and p.err<.005,'invalid broad phase')
        selected = np.degrees(plan['frames'][t]['forearmRadians'])
        choices = []
        for degree in options(row,data['grid'],3,0)[:,1]:
            ids = exact_pairs(p,degree)
            need(len(ids)==sum(row['estimates'][data['grid'].index(degree)].values()),'bad count')
            choices.append(dict(degrees=float(degree),vs2=len(ids-prior),vs3=len(ids-actual),
                                cleared=len(actual-ids)))
        chosen, = [r for r in choices if abs(r['degrees']-selected)<1.e-7]
        best = min(c['vs3'] for c in choices)
        minimal = sorted([c['degrees'] for c in choices if c['vs3']==best],key=abs)
        print(k,t,chosen,'minimum vs3',best,minimal[:4],flush=True)
        rows.append(dict(tick=t,chosen=chosen,minimum=best,choices=choices))
    save(out/(k+'.identity.json'),dict(copy=plan['copy'],target=sha(file),rows=rows,
        lowerBound=sum(r['minimum'] for r in rows),created=sum(r['chosen']['vs3'] for r in rows)))


if __name__=='__main__':
    root,grid,trial = [Path(p).resolve(strict=True) for p in sys.argv[1:]]
    out = Path(tempfile.mkdtemp(prefix='ids-',dir=root/'cufffit'))
    print(out,flush=True)
    for k in '01':
        survey(root,grid,trial,k,out)
