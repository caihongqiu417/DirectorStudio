"""Fit a small neural shader from explicitly separated, local training takes."""
import argparse
from hashlib import sha256
from time import perf_counter
from geometry import Path, json, features, read, rgb, np, cv


def train(orbit,lab,dest,steps=4200,material=False):
    dest.mkdir(parents=True,exist_ok=False)
    rng = np.random.default_rng(9283)
    training = []
    t = perf_counter()
    xs,ys = [],[]
    for root,count in ((orbit,24),(lab,14)):
        for j in range(count):
            folder = root/'frames'/f'{j:04d}'
            f = read(root,j,material=material)
            g = dict(features(f))
            keys = [k for k,a in g.items() for _ in range(a.shape[-1])]
            x = np.concatenate(list(g.values()),axis=2).reshape(-1,len(keys))
            idx = rng.choice(len(x),11000,replace=False)
            xs.append(x[idx])
            target = rgb(folder/'beauty.png').astype(np.float32)
            y = cv.cvtColor(target,cv.COLOR_RGB2GRAY)
            # Use local absolute high-pass as a scale target. No source texels saved.
            micro = cv.blur(np.abs(y-cv.GaussianBlur(y,(5,5),.95)),(5,5))
            base = f['surface'] if material else 80
            ys.append(np.column_stack(((target-base).reshape(-1,3)[idx]/80,micro.ravel()[idx]/18)))
            training.append(dict(folder=str(folder),sha256={file:sha256((folder/file).read_bytes()).hexdigest()
                for file in ['block.png','depth.png','id.png','normal.png','beauty.png','camera.json']+
                (['surface.png'] if material else [])}))
    print('loaded',len(training),perf_counter()-t,flush=True)
    x = np.concatenate(xs)
    y = np.concatenate(ys)
    # Zero denotes a missing channel. Group masks never remove block RGB.
    modes = ['bnzi']*7+['b','bzi','bni','bnz']
    if material:
        modes = [mode+'m' for mode in modes]
    masks = np.array([[set(k)<=set(mode) for k in keys] for mode in modes],np.float32)
    widths = [len(keys),64,40,4]
    params = []
    for a,b in zip(widths,widths[1:]):
        params.extend([rng.normal(0,np.sqrt(1/a),(a,b)).astype(np.float32),np.zeros(b,np.float32)])
    m,v = [[np.zeros_like(p) for p in params] for _ in range(2)]
    loss = []
    w1,b1,w2,b2,w3,b3 = params
    for s in range(1,steps+1):
        ii = rng.integers(len(x),size=768)
        batch = x[ii]*masks[rng.integers(len(modes),size=len(ii))]
        a = np.maximum(0,batch@w1+b1)
        b = np.maximum(0,a@w2+b2)
        e = b@w3+b3-y[ii]
        # Smooth L1. The model estimates colour, not a factual on/off state.
        grad = e/np.sqrt(.12**2+e**2)/len(ii)
        grad[:,3] *= .45
        gb = (grad@w3.T)*(b>0)
        ga = (gb@w2.T)*(a>0)
        grads = [batch.T@ga,ga.sum(0),a.T@gb,gb.sum(0),b.T@grad,grad.sum(0)]
        rate = .0016*(1+np.cos(np.pi*s/steps))+.00018
        for p,m1,m2,h in zip(params,m,v,grads):
            m1 *= .9
            m1 += .1*h
            m2 *= .999
            m2 += .001*h*h
            p -= rate*(m1/(1-.9**s))/(np.sqrt(m2/(1-.999**s))+1e-8)
        if s%500==0 or s==steps:
            loss.append([s,float(np.mean(np.abs(e[:,:3]))*80)])
            print(loss[-1],flush=True)
    path = dest/'paint.npz'
    np.savez(path,*params)
    info = dict(seed=9283,training=training,groups=keys,steps=steps,widths=widths,dropout=modes,
                parameters=sum(a.size for a in params),elapsed=perf_counter()-t,loss=loss,
                sha256=sha256(path.read_bytes()).hexdigest())
    (dest/'train.json').write_text(json.dumps(info,indent=2),encoding='utf8')


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    for key in ('orbit','lab','dest'):
        parser.add_argument(key,type=Path)
    parser.add_argument('--material',action='store_true')
    train(**vars(parser.parse_args()))
