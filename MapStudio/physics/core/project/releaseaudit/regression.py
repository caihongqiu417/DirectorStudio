"""Revalidate the frame-clean but interval-unsafe historical package."""
from extract import (Path,sys,np,hashlib,load,digest,save,need,read_frame,zipfile,
                     gap,hand_name,endpoints,json,tempfile,combinations,narrow)

def verify_hits(section,prev,now):
    rows=section['rows']
    found=[]
    for a,b in sorted(set((h['a'],h['b'])for h in rows)):
        subset=[h for h in rows if h['a']==a and h['b']==b]
        need(all(h['start']==0 and h['end']==0 and h['between']==1 for h in subset),'unexpected classification')
        need(len({(h['i'],h['j']) for h in subset})==len(subset),'duplicate pair')
        fractions=np.array([h['t'] for h in subset])
        need(np.all((fractions>0)&(fractions<1)),'time')
        def faces(key,j):
            ix=[h[key] for h in subset]
            x=prev[j].tri[ix]
            return x+fractions[:,None,None]*(now[j].tri[ix]-x)
        x,y=faces('i',a),faces('j',b)
        need(narrow(x,y)[1].all(),'sweep mismatch')
        # One complete triangle pair at the median witness time. The count
        # refers to distinct pairs over an interval, not a single sample.
        ix=int(np.argsort(fractions)[len(fractions)//2])
        h=subset[ix]
        pair=[dict(index=h['i'],vertices=x[ix].tolist(),material=prev[a].labels[h['i']]),
              dict(index=h['j'],vertices=y[ix].tolist(),material=prev[b].labels[h['j']])]
        found.append(dict(tick=section['tick'],a=a,b=b,count=len(subset),first=float(fractions.min()),
            last=float(fractions.max()),fraction=h['t'],measurement=dict(pairs=1,mm=0,witness=pair)))
    return found

def replay(root,k):
    summary=root/'sweep/check-pcpicJ'
    audit=load(summary/(k+'.audit.json'))
    src=root/'early'/audit['folder']
    need(src.resolve().is_relative_to(root/'early'),'capture path')
    def file(ext):return src/('early'+k+'-after.'+ext)
    copy=root/'review08'/(k+'-avoid.directorpack')
    need(digest(copy.read_bytes())==audit['copy'] and digest(file('directorpack').read_bytes())==audit['player'],'package')
    with zipfile.ZipFile(copy) as current,zipfile.ZipFile(file('directorpack')) as original:
        need(set(current.namelist())==set(original.namelist()),'asset list')
        for name in current.namelist():
            if name=='package.sha256':continue
            x,y=current.read(name),original.read(name)
            if name=='project.director':
                x,y=json.loads(x),json.loads(y)
                doc=x
            need(x==y,'different document or asset')
    cue,=doc['handoffs']
    need(digest(file('states.json').read_bytes())==audit['stateHash'],'state')
    states=load(file('states.json'))['states']
    run=load(src/'run.json')
    need(run['nullGfx'] and run['rewindChecked'] and audit['player'] in run['inputs'].values(),'run')
    need(digest((summary/(k+'.json')).read_bytes())==audit['sha'],'wrong sweep')
    reference=load(summary/(k+'.json'))
    samples=[json.loads(line) for line in (summary/(k+'.jsonl')).read_text('utf8').splitlines()]
    need(len(samples)+1==len(states)==doc['duration']==audit['duration'],'duration')
    mapping=endpoints(cue,states[0]['row']['hands'])
    for pair in combinations(range(5),2):
        if list(pair) not in mapping.values():mapping['pair'+''.join(map(str,pair))]=list(pair)
    rows,hits=[],[]
    hasher=hashlib.sha256()
    with file('bin').open('rb') as f:
        for t,s in enumerate(states):
            body=s['row']
            need(body['tick']==t and [hand_name(h)for h in body['hands']]==audit['order'][:4],'order')
            meshes,framehash=read_frame(f,t,hasher)
            distances={key:gap(meshes[a],meshes[b]) for key,(a,b) in mapping.items()}
            need(not any(g['pairs'] for g in distances.values()),'frame collision')
            rows.append(dict(tick=t,geometry=framehash,distances=distances,owner=body['owner'],
                reportedContact=body['contact'],surfaceGap=body['surfaceGap'],gripApplied=body['gripApplied'],
                giverGuideMm=s['give'],receiverGuideMm=s['take']))
            if t:
                section=samples[t-1]
                need(section['tick']==t-1,'invalid interval')
                hits.extend(verify_hits(section,prev,meshes))
            prev=meshes
        need(not f.read(1),'trailing data')
    need(hasher.hexdigest()==audit['meshHash'],'vertices')
    need(sum(h['count'] for h in hits)==sum(e['count']for e in reference['events']),'sweep counts')
    return dict(schema='cine/contact-evidence@1',copy=audit['copy'],player=audit['player'],
        vertices=audit['meshHash'],states=audit['stateHash'],duration=len(rows),fps=doc['fps'],
        rolePairs=mapping,order=audit['order'],rows=rows,source=str(file('bin').relative_to(root).as_posix()),
        cue={x:cue[x] for x in ['frame','carryStart','carryEnd','missOnPurpose']},
        sweep=dict(sha=audit['sha'],model='linear',intervals=len(samples),clear=not hits,hits=hits))

if __name__=='__main__':
    root=Path(sys.argv[1]).resolve()
    out=Path(tempfile.mkdtemp(prefix='swept-',dir=root/'releaseaudit'))
    print(out,flush=True)
    for k in '01':
        d=replay(root,k)
        save(out/(k+'.json'),d)
        print(k,[(h['tick'],h['count']) for h in d['sweep']['hits']],flush=True)
