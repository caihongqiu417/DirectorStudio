"""Guard the measured support, then cancel avoidable relative-elbow roll."""
from plan import (sys,Path,tempfile,np,read,save,sha,need,unit,length,controls,dynamics,shoulder,
                  Giver,check_source,select,assess,options,temporal_twist)
from native import parse_project


def compensate(m,clav,choice,grid,rows,eligible):
    zeros = np.zeros(len(m.a))
    trial = assess(m,clav,choice,grid,rows)
    def passes(x):
        return all(v['after']<=v['before']+1e-6 for v in x['metrics'].values())
    if passes(trial):
        return zeros,trial
    # Search isolated, small counter-rotations near an increased relative peak.
    hit = trial['metrics']['elbowRelativeStep']['peak']
    for size in np.arange(.25,3.51,.25):
        for i in (hit-1,hit):
            if i not in eligible:
                continue
            for sign in (-1,1):
                top = zeros.copy()
                top[i] = sign*size
                x = assess(m,clav,choice,grid,rows,top)
                if passes(x):
                    return top,x
    raise ValueError('local compensation failed')


def candidate(root,prior,current,fit,grids,out,k):
    doc,cue,*_ = controls(root,k)
    old = Giver(read(prior/(k+'.world.json')),cue,slice(None))
    world = read(current/(k+'.world.json'))
    m = Giver(world,cue,slice(None))
    clav = shoulder(world,cue)
    gp = grids/(k+'.seam.json')
    data = read(gp)
    parent = current/(k+'.directorpack')
    receipt = check_source(current,k,sha(parent))
    _,tape = parse_project(parent,'EX2')
    poles = fit/(k+'.pole.json')
    need(data['trial']==receipt['copy'] and data['prior']==tape['parent']==sha(prior/(k+'.directorpack'))
         and tape['plan']==sha(poles) and data['source']==sha(current/'covers.json')
         and data['residualMm']<.005,'wrong input')
    allowed = [v['tick'] for v in read(poles)['frames'] if v['radians']]
    need(allowed==[v['tick'] for v in tape['keys'] if v['give'].get('radians')],'pivot mismatch')
    rows = data['rows']
    grid = np.array(data['grid'])
    edges = options(m,grid)
    cap = float(abs(temporal_twist(old.lower,old.c-old.b)).max())
    choice = select(grid,[r for r in rows if r['tick'] in allowed],edges,cap,
                    lock=True,priority=True,elbowSlack=.2)
    need(choice is not None,'no eligible path')
    top,report = compensate(m,clav,choice,grid,rows,allowed)
    need(not report['extra'],'worse seam')
    proposal = []
    for t,(a,b) in enumerate(zip(top,grid[choice],strict=True)):
        need(t in allowed or a==b==0,'outside original pivot keys')
        proposal.append(dict(tick=t,upperRadians=float(np.radians(a)),forearmRadians=float(np.radians(b))))
    path = out/(k+'.twist.json')
    save(path,dict(copy=receipt['copy'],frames=proposal))
    save(out/(k+'.report.json'),dict(capture=receipt,target=sha(path),poles=sha(poles),grid=sha(gp),
                                    upperDegrees=top.tolist(),**report))
    print(k,[(t,a,b) for t,(a,b) in enumerate(zip(top.tolist(),report['degrees'])) if a or b])
    print('remaining',report['remaining'])
    for key,x in report['metrics'].items():
        if abs(x['stepIncrease'])>.0001 or x['before']!=x['after']:
            print(key,round(x['before'],4),round(x['after'],4),round(x['stepIncrease'],4))


if __name__=='__main__':
    root,prior,current,fit,grids = [Path(p).resolve(strict=True) for p in sys.argv[1:]]
    out = Path(tempfile.mkdtemp(prefix='twist-',dir=root/'twistplane'))
    print(out,flush=True)
    for k in '01':
        candidate(root,prior,current,fit,grids,out,k)
