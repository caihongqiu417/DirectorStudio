"""A replaceable CPU preview for one static shot. No project writes."""
from geometry import Paint, cv, np, normals, rays, matrix, read, rgb, save, u8, Path, json
from time import perf_counter
from hashlib import sha256
import argparse


def texture(f, amplitude):
    """Generated microcontrast. Does not contain any source texels."""
    cam = f['cameraToWorld'].astype(np.float32)
    p,px = rays(f)
    world = p@cam[:3,:3].T + cam[:3,3]
    n = normals(f)
    scale = px/np.maximum(.18,np.abs(n[...,2]))
    weight = (n@cam[:3,:3].T)**4
    weight /= np.maximum(1e-6,weight.sum(2,keepdims=True))
    noise = np.random.default_rng(8127).standard_normal((512,512),dtype=np.float32)
    a = np.zeros_like(px)
    for freq in (2.5,8.,24.,72.):
        layer = np.zeros_like(px)
        for i in range(3):
            u,v = world[...,(i+1)%3]*freq,world[...,(i+2)%3]*freq
            layer += weight[...,i]*cv.remap(noise,u,v,cv.INTER_LINEAR,borderMode=cv.BORDER_WRAP)
        a += layer*np.clip(1.6-freq*scale,0,1)
    return (a*amplitude*.7*(f['id']>0))[...,None]


def palette_coords(f, base):
    ny = normals(f) @ f['cameraToWorld'][1,:3].astype(np.float32)
    luma = f['block'].mean(2,dtype=np.float32)
    return np.dstack([luma/28, base/64, ny*1.7]).reshape(-1,5)


def assign(ids):
    flat = ids.ravel()
    order = np.argsort(flat,kind='stable')
    for group in np.split(order,np.flatnonzero(np.diff(flat[order]))+1):
        yield flat[group[0]],group


def basis(x,c):
    logits = x@c.T - .5*(x*x).sum(1,keepdims=True) - .5*(c*c).sum(1)
    return np.exp(logits,out=logits)


def elevation(f):
    direction = rays(dict(f,depth=np.ones_like(f['depth'])))[0]
    direction /= np.linalg.norm(direction,axis=2,keepdims=True)
    return direction @ f['cameraToWorld'][1,:3].astype(np.float32)


class Anchor:
    """The only persistent colour memory is the optional first frame."""
    def __init__(self,f,first,base):
        self.f = {k:f[k].copy() for k in ('projection','cameraToWorld','depth','id','normal')}
        self.first = first.copy()
        self.p = rays(f)[0]
        self.normal = normals(f)
        self.tables = {}
        self.sky = None
        sky = (f['depth']==0)&(f['id']==0)
        if sky.sum()>64 and not f['projection'][3,3]:
            # Estimate only a low-frequency elevation profile for missing directions.
            bins = np.rint((elevation(f)[sky]+1)*128).astype(np.int32)
            totals = np.bincount(bins)
            centres = np.flatnonzero(totals>8)
            if len(centres):
                averages = [np.bincount(bins,c[sky])[centres]/totals[centres] for c in first.transpose(2,0,1)]
                self.sky = (centres,averages)
            clear = cv.copyMakeBorder(sky.astype(np.uint8),1,1,1,1,cv.BORDER_CONSTANT,value=0)
            distance = cv.distanceTransform(clear,cv.DIST_L2,3)[1:-1,1:-1]
            self.fade = np.clip(distance/(.065*len(sky)),0,1)
        x = palette_coords(f,base)
        difference = (first-base).reshape(-1,3)
        for key,idx in assign(f['id']):
            if len(idx)<24:
                continue
            rng = np.random.default_rng(437)
            sample = rng.choice(idx,size=min(8192,len(idx)),replace=False)
            centres = x[sample[:min(32,1+len(idx)//64)]]
            a = basis(x[sample],centres)
            gram = a.T@a + np.eye(len(centres),dtype=np.float32)*2.5
            colour = self.first.reshape(-1,3)[sample].astype(np.float32)
            # Guard against large hallucinated saturation on unobserved faces.
            chroma = float(np.percentile(np.ptp(colour,axis=-1),99))
            self.tables[key] = centres,np.linalg.solve(gram,a.T@difference[sample]),chroma

    def colour(self,f,base):
        x = palette_coords(f,base)
        correction = np.zeros_like(base).reshape(-1,3)
        for key,idx in assign(f['id']):
            if key in self.tables:
                c,w,limit = self.tables[key]
                for start in range(0,len(idx),8192):
                    j = idx[start:start+8192]
                    source = base.reshape(-1,3)[j]
                    predicted = source + basis(x[j],c)@w
                    grey = predicted.mean(1,keepdims=True)
                    attenuation = np.minimum(1,(limit+6)/np.maximum(1,np.ptp(predicted,axis=1,keepdims=True)))
                    correction[j] = grey+(predicted-grey)*attenuation-source
        result = base+correction.reshape(base.shape)
        if self.sky and not f['projection'][3,3]:
            sky = (f['depth']==0)&(f['id']==0)
            centres,averages = self.sky
            at = (elevation(f)[sky]+1)*128
            result[sky] = np.column_stack([np.interp(at,centres,c) for c in averages])
        return result

    def reproject(self,f):
        """Validate each bilinear tap separately with ID, plane distance and facing."""
        h,w = f['depth'].shape
        p,current_width = rays(f)
        rel = np.linalg.solve(self.f['cameraToWorld'],f['cameraToWorld']).astype(np.float32)
        q = p@rel[:3,:3].T + rel[:3,3]
        n = normals(f)@rel[:3,:3].T
        proj = self.f['projection'].astype(np.float32)
        z = -q[...,2]
        scale = proj[3,3]-proj[3,2]*z
        x = ((q[...,0]*proj[0,0]-z*proj[0,2]+proj[0,3])/np.maximum(1e-6,scale)+1)*(w/2)-.5
        y = (1-(q[...,1]*proj[1,1]-z*proj[1,2]+proj[1,3])/np.maximum(1e-6,scale))*(h/2)-.5
        valid = (z>0)&(f['depth']>0)&(f['id']>0)&(x>=0)&(x<=w-1)&(y>=0)&(y<=h-1)
        x,y = x.clip(0,w-1),y.clip(0,h-1)
        ix,iy = np.floor(x).astype(np.int32),np.floor(y).astype(np.int32)
        fx,fy = x-ix.astype(np.float32), y-iy.astype(np.float32)
        support = np.zeros_like(z)
        colour = np.zeros_like(q)
        px = 2*scale/(w*abs(proj[0,0]))
        for dx,dy in ((0,0),(1,0),(0,1),(1,1)):
            a,b = np.minimum(iy+dy,h-1),np.minimum(ix+dx,w-1)
            diff = self.p[a,b]-q
            same = valid & (self.f['id'][a,b]==f['id'])
            same &= np.einsum('ijk,ijk->ij',n,self.normal[a,b])>.87
            same &= np.abs(np.einsum('ijk,ijk->ij',diff,n))<.002+px*.16
            same &= np.abs(diff[...,2])<.002+px*4
            wt = same*(fx if dx else 1-fx)*(fy if dy else 1-fy)
            support += wt
            colour += wt[...,None]*self.first[a,b]
        colour /= np.maximum(support[...,None],1e-5)
        # Estimate the projected area ratio on the same tangent plane.
        # A distant ground texel can otherwise be stretched over metres.
        def incidence(point, normal, ortho):
            if ortho:
                return np.abs(normal[...,2])
            return np.abs(np.einsum('ijk,ijk->ij',point,normal))/np.maximum(-point[...,2],1e-5)
        cosine = incidence(q,n,proj[3,3])
        original = incidence(p,normals(f),f['projection'][3,3])
        ratio = (current_width/np.maximum(px,1e-5))**2 * cosine/np.maximum(original,.02)
        weight = np.clip((support-.3)/.62,0,1)*np.clip((ratio-.12)/.35,0,1)
        # The sky has no reliable translation. Project directions at infinity
        # only in perspective, and never sample a foreground silhouette.
        sky = (f['depth']==0)&(f['id']==0)
        if sky.any() and self.sky and not proj[3,3] and not f['projection'][3,3]:
            d = np.ones_like(z)
            direction = rays(dict(f,depth=d))[0]@rel[:3,:3].T
            far = -direction[...,2]
            u = (direction[...,0]*proj[0,0]/np.maximum(1e-6,far)-proj[0,2]+1)*(w/2)-.5
            v = (1-direction[...,1]*proj[1,1]/np.maximum(1e-6,far)+proj[1,2])*(h/2)-.5
            clear = ((self.f['depth']==0)&(self.f['id']==0)).astype(np.float32)
            visible = sky & (far>0) & (cv.remap(clear,u,v,cv.INTER_LINEAR)>.999)
            colour[visible] = cv.remap(self.first,u,v,cv.INTER_LINEAR)[visible]
            weight[visible] = cv.remap(self.fade,u,v,cv.INTER_LINEAR)[visible]
        return colour,weight


class Detail:
    """One instance per shot. Any proposal, undo, jump or key table change resets it."""
    def __init__(self,painter):
        self.painter = painter
        self.reset()

    def reset(self):
        self.anchor = self.token = self.index = None

    def step(self,f,index,scope,keys,*,first=None,grain=0.,cut=False):
        token = (scope,tuple(keys),f['block'].shape)
        if cut or self.token!=token or index!=self.index+1:
            self.reset()
        if f['id'].max()>=len(keys):
            raise ValueError('对象编号超出键表')
        if first is not None and (self.token is not None or first.shape!=f['block'].shape or first.dtype!=np.uint8):
            raise ValueError('只接受片首同尺寸的 8 位 RGB 参考')
        base,strength = self.painter(matrix(f))
        if first is not None:
            self.anchor = Anchor(f,first,base)
        self.token,self.index = token,index
        raw = base + grain*texture(f,strength) if grain else base
        if self.anchor is None:
            return u8(raw),np.zeros(f['id'].shape,np.uint8)
        if first is not None:
            return first.copy(),np.full(f['id'].shape,255,np.uint8)
        ref,alpha = self.anchor.reproject(f)
        corrected = self.anchor.colour(f,base)+(raw-base)
        return u8(corrected+(ref-corrected)*alpha[...,None]),u8(alpha*255)


def render(source,model,dest,start=0,end=None,first=None,grain=0.,material=False):
    """The optional neutral material pass requires a separate model and explicit opt-in."""
    dest.mkdir(parents=True,exist_ok=False)
    t0 = perf_counter()
    meta = json.loads((source/'sequence.json').read_text('utf-8-sig'))
    timeline = list(range(len(meta['track'])))[start:end]
    if start<0 or not timeline:
        raise ValueError('空片段或起点无效')
    stream = Detail(Paint(model))
    if stream.painter.material!=material:
        raise ValueError('材质稿开关与权重类型不符')
    rows=[]
    for j in timeline:
        t = perf_counter()
        frame = read(source,j,material=material)
        anchor = rgb(first) if j==start and first is not None else None
        loaded = perf_counter()
        out,mask = stream.step(frame,j,'offline',meta['keys'],first=anchor,grain=grain)
        complete = perf_counter()
        save(dest/f'{j:04d}.png',out)
        save(dest/f'{j:04d}-reference.png',mask)
        rows.append(dict(index=j,time=meta['track'][j]['time'],referenceShare=float(mask.mean()/255),
                         cpuMs=1000*(complete-loaded),diskToDiskMs=1000*(perf_counter()-t)))
    record=dict(source=str(source),sha256=sha256(model.read_bytes()).hexdigest(),grain=grain,material=material,
                first=str(first) if first else None,seconds=perf_counter()-t0,frames=rows)
    (dest/'run.json').write_text(json.dumps(record,indent=2),encoding='utf8')
    print(dest,len(rows),record['seconds'],flush=True)


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    for key in ('source','model','dest'):
        parser.add_argument(key,type=Path)
    parser.add_argument('--first',type=Path)
    parser.add_argument('--start',type=int,default=0)
    parser.add_argument('--end',type=int)
    parser.add_argument('--grain',type=float,default=0.)
    parser.add_argument('--material',action='store_true')
    render(**vars(parser.parse_args()))
