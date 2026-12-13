"""Input contract for offline preview. No colour or material pass is opened here."""
import os
for k in ('OMP_NUM_THREADS', 'MKL_NUM_THREADS', 'OPENBLAS_NUM_THREADS'):
    os.environ[k] = '1'
os.environ['CUDA_VISIBLE_DEVICES'] = '-1'
import json
from pathlib import Path
import numpy as np
import cv2 as cv
cv.ocl.setUseOpenCL(False)
cv.setNumThreads(1)


def rgb(path):
    bgr = cv.imread(str(path), cv.IMREAD_COLOR)
    if bgr is None:
        raise ValueError(path)
    return cv.cvtColor(bgr, cv.COLOR_BGR2RGB)


def save(path, array):
    if not cv.imwrite(str(path), array[..., ::-1] if array.ndim == 3 else array,
                      [cv.IMWRITE_PNG_COMPRESSION, 2]):
        raise OSError(path)


def u8(a):
    return np.clip(np.rint(a), 0, 255).astype(np.uint8)


def read(root, index, *, material=False):
    folder = Path(root)/'frames'/f'{index:04d}'
    record = json.loads((folder/'camera.json').read_text('utf-8-sig'))
    f = {k:rgb(folder/(k+'.png')) for k in ('block','id','depth','normal')}
    if material:
        f['surface'] = rgb(folder/'surface.png')
    h,w = f['block'].shape[:2]
    if any(a.shape[:2] != (h,w) for a in f.values()) or (w,h)!=(record['width'],record['height']):
        raise ValueError('图层和相机尺寸不一致')
    for k in ('projection','cameraToWorld'):
        f[k] = np.array(record[k],np.float64).reshape((4,4),order='F')
        if not np.isfinite(f[k]).all() or np.linalg.matrix_rank(f[k])!=4:
            raise ValueError(k)
    for k in ('id','depth'):
        f[k] = f[k].astype(np.int32) @ np.array([1,256,65536],np.int32)
    f['depth'] = f['depth'].astype(np.float32)*.001
    return f


def rays(f):
    h,w = f['depth'].shape
    p = f['projection'].astype(np.float32)
    # Ordinary WebGL perspective and ortho frusta, including off-axis crops.
    y,x = np.indices((h,w),np.float32)
    d = f['depth']
    scale = p[3,3]-p[3,2]*d
    u,v = (x+.5)*(2/w)-1, 1-(y+.5)*(2/h)
    pos = np.stack(((u*scale+p[0,2]*d-p[0,3])/p[0,0],
                    (v*scale+p[1,2]*d-p[1,3])/p[1,1],-d),-1)
    return pos, 2*scale/(w*abs(p[0,0]))


def normals(f):
    n = f['normal'].astype(np.float32)/127.5-1
    n /= np.maximum(np.linalg.norm(n,axis=2,keepdims=True),1e-6)
    return n


def spans(pos,n,axis):
    """Distances along a locally planar run, plus relief at both ends.
    Limit by 3 mm quantisation budget and normal encoding error over the step.
    No assumed component dimensions, object classes or image locations.
    """
    p,q = np.moveaxis(pos,axis,1), np.moveaxis(n,axis,1)
    delta = np.diff(p,axis=1)
    length = np.linalg.norm(delta,axis=-1)
    lift = np.einsum('ijk,ijk->ij',delta,q[:,:-1])
    cut = (np.abs(lift)>.003+.009*length) | (np.einsum('ijk,ijk->ij',q[:,1:],q[:,:-1])<.985)
    cols = np.arange(p.shape[1],dtype=np.int32)[None,:]
    starts = np.maximum.accumulate(np.where(np.pad(cut,((0,0),(1,0)),constant_values=True),cols,0),axis=1)
    ends = np.minimum.accumulate(np.where(np.pad(cut,((0,0),(0,1)),constant_values=True),cols,p.shape[1])[:,::-1],axis=1)[:,::-1]
    rows = np.arange(p.shape[0])[:,None]
    width = np.linalg.norm(p[rows,ends]-p[rows,starts],axis=-1)
    left = np.pad(-np.einsum('ijk,ijk->ij',delta,q[:,1:]),((0,0),(1,0)))[rows,starts]
    right = np.pad(lift,((0,0),(0,1)))[rows,ends]
    # Suppress distant end points: a column far away must not tint a whole floor strip.
    falloff = np.maximum(0,1-width/.95)**2*(p[...,2]<0)
    edge = np.minimum(cols-starts,ends-cols).astype(np.float32)
    return [np.moveaxis(a*falloff,1,axis) for a in (1-width/(width+.3),2/(edge+2),
            np.tanh(np.minimum(left,right)/.05),np.tanh(np.maximum(left,right)/.05))]


def features(f):
    # Feature groups also define training-time channel dropout and paired ablations.
    x = (f['block'].astype(np.float32)-180)/64
    gray = x.mean(-1)
    d = f['depth']
    i = f['id']
    n = normals(f)
    ny = n @ f['cameraToWorld'][1,:3].astype(np.float32)
    ny[~f['normal'].any(-1)] = 0  # background normals are undefined
    p,px = rays(f)
    g = {'b':[*np.moveaxis(x,2,0)],'n':[ny,np.abs(ny),n[...,2],np.abs(n[...,0])],
         'z':[d/(d+10),px/(px+.02)],'i':[i==0,i==1,i==2],
         'nz':spans(p,n,1)+spans(p,n,0)}
    edge = np.zeros_like(d)
    edge[1:] = i[1:]!=i[:-1]
    edge[:,1:] = np.maximum(edge[:,1:],i[:,1:]!=i[:,:-1])
    for k in (3,9,25,63):
        def blur(a):
            return cv.blur(a,(k,k))
        avg = blur(gray)
        g['b'] += [avg,np.sqrt(np.maximum(0,blur(gray**2)-avg**2))]
        g['i'].append(blur(edge))
        g['n'].append(1-np.linalg.norm(blur(n),axis=-1))
        z = blur(d)-d
        g['z'].append(z/(np.abs(z)+.1))
    if 'surface' in f:
        # Optional neutral-light material draft. It is never part of the block experiment.
        material = (f['surface'].astype(np.float32)-110)/80
        g['m'] = [*material.transpose(2,0,1),*cv.blur(material,(7,7)).transpose(2,0,1)]
    for group,channels in g.items():
        yield group,np.stack(channels,axis=-1).astype(np.float32)


def matrix(f,channels='bnzim'):
    return np.concatenate([a if set(k)<=set(channels) else np.zeros_like(a)
                           for k,a in features(f)],axis=2)


class Paint:
    def __init__(self, path):
        with np.load(path,allow_pickle=False) as params:
            self.params = [params[f'arr_{i}'] for i in range(6)]
        self.material = self.params[0].shape[0]==46

    def __call__(self, x):
        h,w,c = x.shape
        if self.params[0].shape[0]!=c:
            raise ValueError('材质稿开关与权重类型不符')
        out = np.empty((h*w,4),np.float32)
        w1,b1,w2,b2,w3,b3 = self.params
        for j in range(0,len(out),8192):
            batch = x.reshape(-1,c)[j:j+8192]
            a = np.maximum(0,batch @ w1 + b1)
            b = np.maximum(0,a @ w2 + b2)
            out[j:j+8192] = b @ w3 + b3
        image = out.reshape(h,w,4)
        base = (x[...,-6:-3]*80+110) if self.material else 80
        return np.clip(image[...,:3]*80+base,0,255), np.clip(image[...,3]*18,0,32)
