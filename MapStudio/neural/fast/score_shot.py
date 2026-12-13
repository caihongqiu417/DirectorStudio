"""Hold out every subsequent frame. Geometry and beauty are for scoring only."""
from pathlib import Path
import os
import sys
import json
from time import perf_counter
from hashlib import sha256

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
from shot import ShotStream, FastStream, np, design, SHAPE
from accelerate import cv2
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'tools'))
import learn_preview as score

weights = Path(os.environ['ZAOJING_STREAM_WEIGHTS'])
review = weights.parents[1]


def write(path, info):
    path.write_text(json.dumps(info, ensure_ascii=False, indent=2, allow_nan=False),encoding='utf8')


def run(src, dst, start=0):
    dst.mkdir()
    track = json.loads((src/'sequence.json').read_text(encoding='utf-8-sig'))['track']
    n = len(track)-start
    assert n%2==0 and n>=4
    models = {'v4': FastStream(weights/'surface.json'), 'shot': ShotStream(weights/'surface.json')}
    flip = ShotStream(weights/'surface.json')
    names = ['surface', *models]
    frames, motion, pairs, history, log = [], [], [], {}, []
    previous = None
    for i in range(n):
        frame = score.load(src, i+start, SHAPE[:2], surface=True)
        # No random access to future pictures in either model.
        x = cv2.cvtColor(frame['surface'],cv2.COLOR_RGB2BGR)
        guide = cv2.cvtColor(frame['beauty'],cv2.COLOR_RGB2BGR) if i==0 else None
        row = dict(index=i+start,sha=frame['hash'])
        for key,net in models.items():
            before = perf_counter()
            y = net.step(x,guide,calibrate=not i)
            row[key+'Ms'] = (perf_counter()-before)*1000
            frame[key] = cv2.cvtColor(y,cv2.COLOR_BGR2RGB)
        alt = flip.step(cv2.flip(x,1),None if i else cv2.flip(guide,1),calibrate=not i)
        row['flipMax'] = int(cv2.absdiff(y,cv2.flip(alt,1)).max())
        if i==1:
            net = models['shot']
            exact = np.rint(design(x,net.basis) @ net.readout[1:] + net.readout[0])
            row['nativeMax'] = int(cv2.absdiff(y,exact.clip(0,255).astype('uint8').reshape(x.shape)).max())
            assert row['nativeMax']<=1
        log.append(row)
        for key in ('surface','v4','shot','beauty'):
            assert cv2.imwrite(str(dst/f'{i:03d}-{key}.png'),frame[key][...,::-1])
        # Ignore the supplied reference and the matching return pose.
        if i==0 or i==n-1:
            continue
        other = None
        if i<n//2:
            history[i]=frame
        else:
            j=n-1-i
            possible=history.pop(j)
            if score.same_camera(frame,possible):
                other=possible
                delta={key:frame[key].astype('f')-other[key] for key in names+['beauty']}
                pairs.append(dict(i=i,j=j,**{key:score.mae(delta[key]-delta['beauty']) for key in names}))
        if previous is not None:
            motion.append(dict(index=i, **score.temporal(frame,previous,other,names)))
        previous=frame
        metrics=score.scores(frame,names)
        for key in names:
            metrics[key]['biasY']=float(cv2.cvtColor(frame[key],cv2.COLOR_RGB2GRAY).mean()
                                         -cv2.cvtColor(frame['beauty'],cv2.COLOR_RGB2GRAY).mean())
        frames.append(dict(index=i, **metrics))
    metrics=score.summary(frames,names)
    for key in names:
        metrics[key]['biasY']=float(np.mean([f[key]['biasY'] for f in frames]))
    result=dict(source=str(src), first=start, count=n, weightsSHA256=sha256((weights/'surface.json').read_bytes()).hexdigest(),
                scores=metrics,motion=score.temporal_summary(motion,names),
                returnError={key:float(np.mean([p[key] for p in pairs])) if pairs else None for key in names},
                validation=models['shot'].validation, mirrorMax=max(r['flipMax'] for r in log))
    write(dst/'report.json',dict(summary=result,frames=frames,pairs=pairs,motion=motion,times=log))
    print(dst.name,'pairs',len(pairs),'mirror max',result['mirrorMax'],flush=True)
    for name in names:
        print(name,*[round(v,3) if v is not None else None for v in
          [metrics[name][k] for k in ['mae','ssimY','idBoundary','biasY']]+
          list(result['motion'][name].values())+[result['returnError'][name]]],flush=True)
    return result


def checks():
    data=review/'DetailRestore-1213/shots'
    def both(sub):
        return [cv2.imread(str(data/sub/'frames/0000'/(k+'.png'))) for k in ['surface','beauty']]
    a,b=both('test')
    other,_=both('swap')
    p=ShotStream(weights/'surface.json')
    p.step(a,b,calibrate=True)
    original=p.step(a)
    changed=p.step(other)
    assert np.array_equal(original,p.step(a))
    same=(a==other).all(2)
    assert not np.array_equal(original,changed)
    assert np.array_equal(original[same],changed[same])
    p.reset()
    assert p.readout is None
    assert np.array_equal(p.step(a),FastStream(weights/'surface.json').step(a))
    p.reset()
    p.step(a,a,calibrate=True)
    assert np.array_equal(p.step(other),other)
    return dict(changedPixels=int((~same).sum()),outside=int((original[same]!=changed[same]).sum()),
                returnExact=True,identity=True,resetMatchesOriginal=True)


if __name__=='__main__':
    dst=Path(sys.argv[1])
    dst.mkdir()
    all_scores={'checks':checks()}
    for name,src,start in [('arch',weights.parent/'arch-input',0),('garden',weights.parent/'garden-input',0),
                           ('house',review/'stream/turbo',24),('room',review/'DetailRestore-1213/shots/test',0)]:
        all_scores[name]=run(src,dst/name,start)
        write(dst/'scores.json',all_scores)
