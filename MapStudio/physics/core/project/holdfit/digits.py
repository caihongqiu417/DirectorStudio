"""Measure the six original hand surface groups without assigning new finger identities."""
from audit import (Path,sys,load,save,digest,hashlib,zstd,Buffer,translated,read_frame,
                   np,struct,io,Mesh,gap,need)

def measure(job,k):
    root=job.parents[1]
    source=load(root/'releaseaudit/review-GEXRmn'/(k+'.retreat.evidence.json'))
    binary=root/source['source']
    need(binary.resolve().is_relative_to(root/'retreat'),'archive')
    scan_path=job/(k+'.scan.json')
    scan=load(scan_path)
    need(load(job/'binding.json')[k]['scan']==digest(scan_path.read_bytes()),'scan')
    index=source['rolePairs']['giver'][0]
    prior=load(binary.parent/(k+'.distance.json'))
    labels=binary.parent/(k+'.digits.bin')
    with labels.open('rb') as f:
        groups=[np.frombuffer(f.read(struct.unpack('<i',f.read(4))[0]),dtype='u1') for _ in range(4)]
    rows=[]
    with zstd.open(binary,'rb') as stream:
        h=hashlib.sha256()
        for t in range(source['duration']):
            b=Buffer(stream)
            meshes,base=read_frame(b,t,h)
            need(base==source['rows'][t]['geometry'],'raw geometry')
            if t not in scan['changed']:continue
            translated(b.bytes,np.array(scan['rows'][t]['delta'])*[-1,1,1])
            candidate,sha=read_frame(io.BytesIO(b.bytes),t,hashlib.sha256())
            need(sha==scan['rows'][t]['geometry'],'shifted geometry')
            hand=meshes[index]
            need(len(groups[index])==len(hand.tri),'finger labels')
            records=[]
            for part in prior[t]['hands'][index]['parts']:
                idx=np.flatnonzero(groups[index]==part['digit'])
                section=Mesh(hand.tri[idx],hand.labels,idx)
                limit=(part['mm']+5)/1000
                old=gap(section,meshes[4],limit)
                new=gap(section,candidate[4],limit)
                need(abs(old['mm']-part['mm'])<.002,'group mismatch')
                need(new['pairs']==0 and new['mm']>0,'finger collision')
                records.append(dict(group=part['digit'],beforeMm=old['mm'],afterMm=new['mm'],
                    material=new['witness'][0]['material'],faces=[f['index'] for f in new['witness']]))
            rows.append(dict(tick=t,parts=records))
        need(h.hexdigest()==scan['original'],'source hash')
    save(job/(k+'.digits.json'),dict(copy=scan['copy'],candidate=scan['candidate'],groups=digest(labels.read_bytes()),rows=rows))
    print(k,[(r['tick'],[round(d['afterMm'],3)for d in r['parts'][:3]])for r in rows],flush=True)

if __name__=='__main__':
    job=Path(sys.argv[1]).resolve()
    need(job.parent.name=='holdfit','output')
    for k in '01':measure(job,k)
