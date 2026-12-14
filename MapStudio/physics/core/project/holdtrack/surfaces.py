"""Compare same-process reopens with an independent launch of the saved copy."""
import sys,gzip
from pathlib import Path
import numpy as np
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'holdmeasure'))
from measure import Frame,read,sha,need

def compare(warm,cold,k,states,reference,archive,original):
    for run in [warm,cold]:
        log=(run/'player.log').read_text('utf8',errors='replace')
        need(all(s in log for s in ['READBACK_COMPLETE','NullGfxDevice','WORLD_REVERSE_OK']),'Incomplete capture')
    need(sha(warm/(k+'.directorpack'))==sha(original),'Wrong warm project')
    link=read(cold/'selection.json')
    need(link['saved']==sha(archive) and link['k']==k,'Wrong standalone project')
    need(read(warm/(k+'.states.json'))['states']==states,'History recheck does not reproduce')
    need(read(cold/(k+'.states.json'))['states']==reference,'New process replay differs from preview')
    peaks=[0.]*5
    rows=[]
    with gzip.open(warm/(k+'.mesh.gz'),'rb') as before,gzip.open(cold/(k+'.mesh.gz'),'rb') as after:
        for t,(a,b) in enumerate(zip(states,reference,strict=True)):
            x,y=Frame(before,t),Frame(after,t)
            need((x.sha,y.sha)==(a['geometry'],b['geometry']),'Unbound geometry')
            need(dict(a,geometry=b['geometry'])==b,'Non-geometry state changed')
            need(x.groups==y.groups,'Material, topology or count changed')
            maximum=[]
            for i,(_,_,parts) in enumerate(x.groups):
                peak=0.
                for _,n,off in parts:
                    if not n:continue
                    def xyz(f):return np.frombuffer(f.raw,dtype='<f4',count=9*n,offset=off).reshape(-1,3)
                    delta=xyz(x).astype(float)-xyz(y)
                    value=float(np.sqrt(np.einsum('ij,ij->i',delta,delta).max())*1000)
                    need(np.isfinite(value),'Non-finite vertex')
                    peak=max(peak,value)
                peaks[i]=max(peak,peaks[i])
                maximum.append(peak)
            rows.append(dict(tick=t,maximumMM=maximum))
        need(before.read(1)==after.read(1)==b'','Unexpected trailing frames')
    print('Maximum distance in mm',peaks,flush=True)
    need(max(peaks)<.001,'Vertex tolerance exceeded')
    return dict(warm=warm.name,cold=cold.name,maximumMM=peaks,rows=rows,exactStandalone=True)
