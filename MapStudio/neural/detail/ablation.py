"""Generate controlled ablations without access to any later colour images."""
import sys
from time import perf_counter
from hashlib import sha256
from detail import Anchor, Paint, cv, np, read, rgb, save, u8, Path, json, texture
from geometry import features
sys.path.append(str(Path(__file__).resolve().parents[1]/'stream'))
from temporal import Stream

MODES = {'white':'b','noNormal':'bzi','noDepth':'bni','noId':'bnz','net':'bnzi'}
TITLES = {'house':'穿门','arch':'拱廊','garden':'林道','reverse':'背面穿行'}


def jobs(root,shots):
    return {'house':(root/'stream/turbo',24,72),'arch':(root/'NeuralStream-1213/arch-input',0,16),
            'garden':(root/'NeuralStream-1213/garden-input',0,16),'reverse':(shots/'test',0,20)}


def generate(source,start,end,model,old,dest):
    dest.mkdir(parents=True)
    paint = Paint(model)
    streams = [Stream(old),Stream(old)]
    rows = []
    for i in range(start,end):
        f = read(source,i)
        folder = dest/f'{i:04d}'
        folder.mkdir()
        seed = rgb(source/'frames'/f'{start:04d}'/'beauty.png') if i==start else None
        before = perf_counter()
        chunks = dict(features(f))
        compiled = perf_counter()
        for k,m in MODES.items():
            x = np.concatenate([a if set(key)<=set(m) else np.zeros_like(a) for key,a in chunks.items()],axis=2)
            base,scale = paint(x)
            save(folder/(k+'.png'),u8(base))
        # 'net' is the full unmasked model. Isolate colour fit, reprojected RGB and noise.
        if seed is not None:
            anchor = Anchor(f,seed,base)
        mapped,alpha = anchor.reproject(f)
        palette = anchor.colour(f,base)
        grain = texture(f,scale)
        save(folder/'synthesis.png',u8(base+grain))
        save(folder/'colour.png',u8(palette))
        save(folder/'direct.png',u8(base+(mapped-base)*alpha[...,None]))
        save(folder/'clean.png',u8(palette+(mapped-palette)*alpha[...,None]))
        bgr = cv.cvtColor(f['block'],cv.COLOR_RGB2BGR)
        save(folder/'old.png',streams[0].step(bgr)[...,::-1])
        save(folder/'oldKey.png',streams[1].step(bgr,None if seed is None else seed[...,::-1].copy(),calibrate=True)[...,::-1])
        cold = Stream(old)
        save(folder/'single.png',cold.step(bgr)[...,::-1])
        inputs = [source/'frames'/folder.name/(n+'.png') for n in ('block','normal','id','depth')]
        inputs.append(source/'frames'/folder.name/'camera.json')
        rows.append(dict(index=i,featuresMs=(compiled-before)*1000,
                         inputHash=sha256(b''.join(p.read_bytes() for p in inputs)).hexdigest()))
        if i%8==7:
            print(dest.name,i,flush=True)
    (dest/'run.json').write_text(json.dumps(dict(source=str(source),inputs=rows,
        model=sha256(model.read_bytes()).hexdigest(),previous=sha256(old.read_bytes()).hexdigest()),indent=2),'utf8')


if __name__=='__main__':
    review,shots,model,out = map(Path,sys.argv[1:])
    for name,job in jobs(review,shots).items():
        generate(*job,model,review/'NeuralStream-1213/v4/block.json',out/name)
