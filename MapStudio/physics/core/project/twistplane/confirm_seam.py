"""Independent count of actual strict intersections in the giving wrist join."""
from seam import (sys,Path,np,tempfile,controls,frames,triangles,arm_faces,pairs,count,contacts,
                  read,save,need,sha,check_source)
from plan import added


def verify(root,tuned,fit,native,k,out):
    doc,cue,rows,slots,copy,_ = controls(root,k)
    c = slots[0]
    signed = check_source(tuned,k,sha(tuned/(k+'.directorpack')))
    report = read(fit/(k+'.report.json'))
    host = read(native/(k+'.native.json'))
    need(host['actual']==signed and host['calibration']['axis']==report['target']==sha(fit/(k+'.twist.json')),
         'unbound plan')
    meta, = [v for v in read(tuned/'covers.json') if v['file']==k+'.arms.gz']
    arms = list(arm_faces(tuned/meta['file'],meta,c))
    checks = []
    for t,f in frames(root,k,tuned,signed['copy']):
        if not meta['first']<=t<=meta['last']:
            continue
        j = t-meta['first']
        tick,a,left = arms[j]
        b = triangles(f,c)
        right = [name for name,size,_ in f.groups[c][2] for _ in range(size)]
        ids = list(pairs(a,b,0.))
        m = {}
        if ids:
            i,v = [np.concatenate(q) for q in zip(*ids)]
            m = contacts(*count(a,b,i,v),(np.array(left),np.array(right)))
        row = report['samples'][j]
        need(row['tick']==t==tick,'wrong join frame')
        checks.append(dict(**row,measured=m,mismatch=m!=row['estimate'],
                           newOverPrevious=added(m,row['actual']),newOverThird=added(m,row['prior'])))
    need(len(checks)==len(report['samples']),'incomplete coverage')
    summary = dict(totals={key:sum(sum(row[key].values()) for row in checks)
                          for key in ('prior','actual','estimate','measured')},
                   differing=[r['tick'] for r in checks if r['mismatch']],
                   newOverPrevious=sum(r['newOverPrevious'] for r in checks),
                   newOverThird=sum(r['newOverThird'] for r in checks))
    save(out/(k+'.wrist.json'),dict(arms=meta,receipt=signed,axis=host['calibration'],
                                   summary=summary,frames=checks))
    print(k,summary,flush=True)
    for r in checks:
        if r['mismatch'] or r['before']:
            print(r['tick'],r['estimate'],r['measured'])


if __name__=='__main__':
    args = [Path(p).resolve(strict=True) for p in sys.argv[1:]]
    need(len(read(args[1]/'receipt.json'))==2 and len(read(args[1]/'covers.json'))==4,'missing capture')
    out = Path(tempfile.mkdtemp(prefix='wrist-',dir=args[0]/'twistplane'))
    print(out,flush=True)
    for k in '01':
        verify(*args,k,out)
