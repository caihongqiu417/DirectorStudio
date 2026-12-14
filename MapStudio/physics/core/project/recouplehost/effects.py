"""Measure reloaded surface motion separately from differences between takes."""
from replay import sys,AREA,local,read,write,check,verify,need
import numpy as np


def contrast(job):
    check(job)
    shots=[verify.Shot(job,r['label']) for r in read(job/'run.json')['reports']]
    ref=shots[0]
    results=[]
    for shot in shots:
        need(ref.surfaces==shot.surfaces and ref.frames==shot.frames and ref.fps==shot.fps,'Different scene')
        rows=[]
        for key,kind in ref.surfaces.items():
            a=ref.models[key].actual.astype(float)
            b=shot.models[key].actual.astype(float)
            need(a.shape==b.shape,'Surface changed size')
            def extent(d):
                delta=np.linalg.norm(d,axis=-1).max(axis=1)*1000
                frames=np.where(delta>.001)[0]
                return dict(peakMM=float(delta.max()),peakFrame=int(delta.argmax()),
                            firstFrame=int(frames[0]) if len(frames) else None,frames=len(frames))
            rows.append(dict(id=key,kind=kind,motion=extent(b-b[:1]),edited=extent(b-a)))
        results.append(dict(label=shot.label,rows=rows))
        for kind in sorted(set(ref.surfaces.values())):
            items=[item for item in rows if item['kind']==kind]
            print(shot.label,kind,'motion',max(r['motion']['peakMM'] for r in items),
                  'change',max(r['edited']['peakMM'] for r in items))
    output=job/'effects.json'
    if output.exists():need(read(output)==results,'Unexpected surface difference')
    else:write(output,results)


if __name__=='__main__':
    contrast(local(AREA,sys.argv[1]))
