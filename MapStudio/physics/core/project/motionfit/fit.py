"""Bind compact piecewise-rigid box tracks to sampled deforming surfaces.
Positions are in metres. Only measured actor vertices enter the fit.
Object trajectories, their sizes and hit times are not inputs to the fitter.
"""
from pathlib import Path
import json, sys, tempfile, argparse, os
os.environ.update(OPENBLAS_NUM_THREADS="1",OMP_NUM_THREADS="1",MKL_NUM_THREADS="1")
import numpy as np
from scipy.spatial.transform import Rotation
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"skinwalk"))
from cloud import Cloud,ZONE

def proper(basis):
    fixed=basis.copy()
    fixed[...,2]*=np.where(np.linalg.det(fixed)<0,-1.,1.)[...,None]
    return fixed

def chunks(rest,count):
    """Spatial median partitions. Split the longest remaining extent first."""
    def cut(index):
        p=rest[index]
        _,v=np.linalg.eigh(np.cov(p.T))
        axis=v[:,-1]
        return np.ptp(p@axis), index[np.argsort(p@axis,kind='stable')]
    leaves=[cut(np.arange(len(rest)))]
    while len(leaves)<count:
        active=[k for k,l in enumerate(leaves) if len(l[1])>=24 and l[0]>.01]
        if not active:break
        _,idx=leaves.pop(max(active,key=lambda k:leaves[k][0]))
        leaves.extend([cut(x) for x in np.array_split(idx,2)])
    return [index for _,index in leaves]

def oriented(points,spacing=0):
    """Use the closest proper rotation, with translation from oriented bounds.
    The centre of a deformed surface can move relative to its rigid frame.
    """
    centre=points.mean(axis=1,keepdims=True)
    p=points-centre
    u,s,vt=np.linalg.svd(p.transpose(0,2,1)@p[0])
    if np.any(s[:,1]<1e-12):
        raise ValueError("Degenerate surface segment")
    u[:,:,2]*=np.sign(np.linalg.det(u@vt))[:,None]
    _,axes=np.linalg.eigh(p[0].T@p[0])
    basis=u@vt@proper(axes)
    local=p@basis
    lo=local.min(1)
    hi=local.max(1)
    size=np.maximum((hi-lo).max(0),.001)
    positions=centre[:,0]+np.einsum('fij,fj->fi',basis,(hi+lo)/2)
    q=Rotation.from_matrix(basis).as_quat()
    for i in range(1,len(q)):
        if q[i]@q[i-1]<0:q[i]*=-1
    error=(np.abs((points-positions[:,None,:])@basis)-size/2).max()
    if not np.isfinite(error) or error>1e-7:raise ValueError("Vertex outside its fitted piece")
    result=dict(size=size.tolist(),count=points.shape[1],position=positions.tolist(),rotation=q.tolist())
    if spacing:
        # A surface cloud follows each patch, including concavities. Pick
        # actual vertex tracks, not corners of the enclosing box.
        tracks=(points-positions[:,None,:])@basis
        mean=tracks.mean(0)
        distance=np.full(len(mean),np.inf)
        chosen=[]
        k=int(np.argmax(np.linalg.norm(mean,axis=1)))
        while len(chosen)<min(80,len(mean)) and distance.max()>spacing:
            chosen.append(k)
            distance=np.minimum(distance,np.linalg.norm(mean-mean[k],axis=1))
            k=int(np.argmax(distance))
        residual=np.linalg.norm(tracks[:,chosen]-mean[None,chosen],axis=-1)
        result.update(sites=mean[chosen].tolist(),cover=float(distance.max()),
                      error=float(residual.max()),p95=float(np.quantile(residual,.95)))
    return result

def fit(stem,parts,spacing):
    cloud=Cloud(stem)
    frames=cloud.data['duration']
    if len(cloud.names)!=6 or len({s.rsplit('/',1)[0] for s in cloud.names})!=1:
        raise ValueError("Expected one sampled performer")
    actor=cloud.names[0].rsplit('/',1)[0]
    if not np.isfinite(cloud.joints).all():raise ValueError("Invalid joint samples")
    flip=np.array([-1.,1.,1.])
    measurements=[]
    for k,name in enumerate(ZONE[1:]):
        keep=np.where(cloud.zones==k+1)[0]
        if not len(keep):continue
        points=np.asarray(cloud.world[:,keep,:],float)*flip
        joint=cloud.names.index(actor+'/'+name)
        segment=dict(joint=name,anchor=(cloud.joints[:,joint]*flip).tolist(),pieces=[])
        for group in chunks(points[0],parts):
            segment['pieces'].append(oriented(points[:,group],spacing))
        measurements.append(segment)
    if not measurements:raise ValueError("The sample has no bound surfaces")
    return dict(format="cine/parts@1",actor=actor,fps=cloud.fps,frames=frames,segments=measurements)

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('sample',type=Path)
    parser.add_argument('out',type=Path)
    parser.add_argument('names',nargs='+')
    parser.add_argument('--parts',type=int,default=8)
    parser.add_argument('--spacing-mm',type=float,default=0)
    args=parser.parse_args()
    if not 1<=args.parts<=64:raise ValueError("Use 1 to 64 pieces per segment")
    if not 0<=args.spacing_mm<=100:raise ValueError("Invalid sampling distance")
    info=json.loads((args.sample/'run.json').read_text('utf8'))
    assert info['rewindExact']
    args.out.mkdir(parents=True,exist_ok=True)
    dest=Path(tempfile.mkdtemp(prefix='bind-',dir=args.out))
    print(dest,flush=True)
    for key in args.names:
        if key not in info['sources'] or not key.isascii() or not key.replace('-','').isalnum():raise ValueError(key)
        result=fit(args.sample/key,args.parts,args.spacing_mm/1000)
        result["sampleSHA256"]=info['sources'][key]['sha256']
        with (dest/(key+'.json')).open('x',encoding='utf8') as output:
            json.dump(result,output,allow_nan=False,separators=(',',':'))
        print(key,result['actor'],[len(item["pieces"]) for item in result["segments"]])
if __name__=="__main__":main()
