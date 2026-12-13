"""Paired held-out fast-turn comparison for the browser guide pass."""
import sys
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
from score_shot import weights, FastStream, ShotStream, write, np, cv2, score, SHAPE, json
from verify import usage


def read(path):
    img = cv2.imread(str(path))
    assert img.shape == SHAPE
    return img


def run(root, name):
    folder = root/name
    track = json.loads((folder/'track.json').read_text(encoding='utf-8'))
    report = json.loads((root/(name+'.json')).read_text(encoding='utf-8'))
    params = np.fromfile(folder/'map.f32',dtype='<f4')
    w = weights/'surface.json'
    models = dict(v4=FastStream(w),neutral=ShotStream(w),skyShot=ShotStream(w),
                  litV4=FastStream(w),native=ShotStream(w))
    feeds = dict(v4='surface',neutral='surface',skyShot='sky',litV4='lit',native='lit')
    names = ['surface','v4','neutral','sky','skyShot','lit','litV4','predicted']
    scores,pairs,previous = [],[],{}
    total_diff = 0
    maximum = 0
    for i,view in enumerate(track):
        images = {k:read(folder/f'{i}-{k}.png') for k in ('surface','sky','lit','beauty','predicted')}
        for key,net in models.items():
            images[key] = net.step(images[feeds[key]],images['beauty'] if i==0 else None,calibrate=i==0)
            if key in ('v4','neutral'):
                assert cv2.imwrite(str(folder/f'{i}-{key}.png'),images[key])
        if i==0:
            net=models['native']
            matrix=np.concatenate((net.hidden.ravel(),net.readout.ravel()))
            assert np.array_equal(params,matrix)
            continue
        d=cv2.absdiff(images['native'],images['predicted'])
        total_diff+=int(d.sum())
        maximum=max(maximum,int(d.max()))
        # Omit all returns to the initial camera, even at a different time.
        if np.allclose(view['eye'],track[0]['eye']):
            continue
        def err(k):
            a,b=images[k],images['beauty']
            return dict(mae=float(cv2.absdiff(a,b).mean()),ssim=score.ssim(a[...,::-1],b[...,::-1]),
                        bias=float(cv2.cvtColor(a,cv2.COLOR_BGR2GRAY).mean()-cv2.cvtColor(b,cv2.COLOR_BGR2GRAY).mean()))
        scores.append(dict(index=i,**{k:err(k) for k in names}))
        # Exact repeated poses on the horizontal sweep and the reverse orbit.
        pose=tuple(np.round(view['eye'],8))
        if pose in previous:
            j,old=previous.pop(pose)
            truth=images['beauty'].astype('f')-old['beauty']
            pairs.append(dict(i=i,j=j,**{k:score.mae(images[k].astype('f')-old[k]-truth) for k in names}))
        else:
            previous[pose]=(i,images)
    summary = {name:{k:float(np.mean([s[name][k] for s in scores])) for k in ['mae','ssim','bias']} for name in names}
    for key in names:
        summary[key]['return']=float(np.mean([s[key] for s in pairs])) if pairs else None
    result=dict(scores=summary, frames=len(scores),pairs=len(pairs),cpuVsGL=dict(max=maximum,mae=total_diff/((len(track)-1)*np.prod(SHAPE))),
                validation=models['native'].validation)
    print(name,len(scores),len(pairs),result['cpuVsGL'])
    for k,s in summary.items():
        print(k,*[round(v,3) if v is not None else None for v in s.values()],flush=True)
    write(folder/'quality.json',dict(summary=result,frames=scores,pairs=pairs))
    assert maximum<=1,maximum
    return result


if __name__=='__main__':
    root=Path(sys.argv[1])
    results={}
    for scene in ('arch','garden'):
        results[scene]=run(root,scene)
        # Select just the sustained draw-and-predict portion of usage.jsonl.
        times=json.loads((root/(scene+'.json')).read_text())['local']
        write(root/(scene+'-local.json'),times)
        results[scene]['usage']=usage(root,scene+'-local')
    write(root/'quality.json',results)
