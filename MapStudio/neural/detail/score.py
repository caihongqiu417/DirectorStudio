"""Separate retrospective scorer, never imported by prediction or training."""
from ablation import Path, np, cv, read, rgb, json, sys, jobs, TITLES, MODES, Stream, save
sys.path.append(str(Path(__file__).resolve().parents[2]/'tools'))
from learn_preview import temporal, temporal_summary, same_camera, mae, ssim, reproject
import csv

VARIANTS = ['single','old','oldKey',*MODES,'synthesis','colour','direct','clean']
NAMES = ['block','surface',*VARIANTS,'hq','surfaceKey','asset']
FIELDS = ['mae','ssim','nearMAE','detailError','falseDetail','warpResidual','revealedMAE','reappearedMAE','returnError']
# Fixed SCREEN regions only in the score. X and Y end exclusive.
REGIONS = {34:{'left':(172,115,210,170),'right':(302,115,340,170),
               'passage':(233,114,279,198),'floor':(161,211,350,281)},
           36:{'unlit':(77,109,120,170),'lit':(149,109,193,170)}}


def picture(src,root,name,i):
    key = f'{i:04d}'
    folder = src/'frames'/key
    f = read(src,i)
    for kind in ['surface','beauty']:
        f[kind] = rgb(folder/(kind+'.png'))
    for tag in VARIANTS:
        f[tag] = rgb(root/'ablation'/name/key/(tag+'.png'))
    for tag in ('hq','surfaceKey','asset'):
        f[tag] = rgb(root/tag/name/(key+'.png'))
    actual = rgb(root/'final'/name/(key+'.png'))
    if i>int(json.loads((root/'final'/name/'run.json').read_text('utf8'))['frames'][0]['index']):
        assert np.array_equal(f['clean'],actual), (name,i)
    f['clean']=actual
    f['mask'] = cv.imread(str(root/'final'/name/(key+'-reference.png')),cv.IMREAD_GRAYSCALE)
    if f['mask'] is None:
        raise ValueError(key)
    return f


def highpass(a):
    y = cv.cvtColor(a,cv.COLOR_RGB2GRAY).astype(np.float32)
    return y-cv.GaussianBlur(y,(5,5),1.1)


def metrics(f):
    target = f['beauty'].astype(np.float32)
    hp = highpass(f['beauty'])
    close = (f['depth']>0)&(f['depth']<10)&(f['id']>0)
    row = dict(nearCount=int(close.sum()),share=float(f['mask'].mean()/255))
    for k in NAMES:
        diff = f[k].astype(np.float32)-target
        candidate = highpass(f[k])
        row[k] = dict(mae=mae(diff),ssim=ssim(f[k],f['beauty']),nearMAE=mae(diff,close),
            detailError=mae(candidate-hp),falseDetail=float(((np.abs(candidate)>14)&(np.abs(hp)<4)).mean()))
    return row


def sample(f,box):
    x,y,x1,y1 = box
    out = dict(box=box,share=float(f['mask'][y:y1,x:x1].mean()/255))
    for k in [*NAMES,'beauty']:
        p = f[k][y:y1,x:x1]
        lum = cv.cvtColor(p,cv.COLOR_RGB2GRAY)
        out[k] = dict(rgb=p.mean((0,1)).tolist(),sd=float(lum.std()),
                      mae=mae(p.astype(np.float32)-f['beauty'][y:y1,x:x1]))
    return out


def run(name,job,root):
    src,start,end = job
    timing = json.loads((root/'final'/name/'run.json').read_text('utf8'))
    data = json.loads((root/'ablation'/name/'run.json').read_text('utf8'))
    assert timing['sha256']==data['model'] and len(timing['frames'])==end-start
    # Verify the endpoints are the same pose. Neither appears in the score.
    keyframe = read(src,start)
    assert same_camera(keyframe,read(src,end-1))
    frames,motion,returns,regions = [],[],[],{}
    prev = None
    for i in range(start+1,end-1):
        f = picture(src,root,name,i)
        assert not same_camera(f,keyframe)
        # Re-score the prior model only after verifying the real PNG series.
        if name!='reverse':
            prev_dir=src.parents[1]/'NeuralStream-1213' if name=='house' else src.parent
            for folder,tag in [(name+'-key','oldKey'),('house4' if name=='house' else name,'old')]:
                assert np.array_equal(f[tag],rgb(prev_dir/folder/f'{i:04d}'/'blockTime.png')), (name,i,tag)
        row = metrics(f)
        frames.append(dict(index=i,**row))
        if name=='house' and i in REGIONS:
            regions[i] = {n:sample(f,b) for n,b in REGIONS[i].items()}
        old = None
        if i>=(start+end)//2:
            j=start+end-1-i
            old=picture(src,root,name,j)
            assert same_camera(old,f)
            delta = f['beauty'].astype(np.float32)-old['beauty']
            returns.append(dict(index=i,paired=j,**{k:mae(f[k].astype(np.float32)-old[k]-delta) for k in NAMES}))
        if prev:
            motion.append(dict(index=i,**temporal(f,prev,old,NAMES)))
        prev=f
    summary = temporal_summary(motion,NAMES)
    score = {}
    for k in NAMES:
        row = {field:float(np.mean([r[k][field] for r in frames])) for field in FIELDS[:5] if field!='nearMAE'}
        count = sum(r['nearCount'] for r in frames)
        row['nearMAE'] = sum((r[k]['nearMAE'] or 0)*r['nearCount'] for r in frames)/count if count else None
        score[k] = dict(**row,**summary[k],returnError=float(np.mean([r[k] for r in returns])))
    for tag in ('clean','surfaceKey','asset'):
        print(name,tag,{k:round(v,4) for k,v in score[tag].items() if v is not None},flush=True)
    speed = [r['cpuMs'] for r in timing['frames']]
    perf = dict(cold=speed[0],p50=float(np.median(speed[1:])),p95=float(np.percentile(speed[1:],95)),
                diskFps=len(speed)/timing['seconds'],seconds=timing['seconds'])
    return dict(name=name,source=str(src),frames=frames,score=score,regions=regions,
                referenceShare=float(np.mean([r['share'] for r in frames])),
                cpu=perf,motion=motion,returns=returns,samples={k:v for k,v in summary.items() if k not in NAMES})


if __name__=='__main__':
    review,shots,root = map(Path,sys.argv[1:])
    with (root/'scores.csv').open('x',newline='',encoding='utf-8-sig') as table:
        writer = csv.writer(table)
        writer.writerow(['scene','method',*FIELDS])
        for name,job in jobs(review,shots).items():
            src,start,end=job
            dest=root/'surfaceKey'/name
            dest.mkdir(parents=True)
            stream=Stream(review/'NeuralStream-1213/v4/surface.json')
            for i in range(start,end):
                folder=src/'frames'/f'{i:04d}'
                first=rgb(folder/'beauty.png')[...,::-1].copy() if i==start else None
                prediction=stream.step(rgb(folder/'surface.png')[...,::-1].copy(),first,calibrate=True)[...,::-1]
                if name!='reverse':
                    assert np.array_equal(prediction,rgb(review/'NeuralStream-1213'/(name+'-key')/folder.name/'surfaceTime.png'))
                save(dest/(folder.name+'.png'),prediction)
            report=run(name,job,root)
            (root/'final'/name/'scores.json').write_text(json.dumps(report,indent=2,allow_nan=False),'utf8')
            for tag,row in report['score'].items():
                writer.writerow([name,tag,*[row[k] for k in FIELDS]])
            table.flush()
