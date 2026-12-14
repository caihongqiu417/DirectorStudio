from solver import *

def tables(loaded,k):
    scores=read(loaded/'scores.json')[k]
    cue,t,idx,guide,localAxis=basis(k)
    control=read(loaded/(k+'.plan.json'))['trials']
    standard=np.array([[r[f] for f in ['bend','world','relative']] for r in guide])
    peak=np.argmax(standard[:,2])
    def loss(tag):
        features=np.array([[r[f] for f in ['bend','world','relative']] for r in scores[tag]])
        ratio=features[peak-1:peak+2]/standard[peak-1:peak+2]
        return float(np.max(ratio)+.1*np.mean(ratio)+.01*np.max(features[:,2]))
    # Find a continuous seed before linearising the native solver once more.
    start=min((x for x in control if len(x['other'])==1),key=lambda x:loss(x['tag']))
    trials=perturb(baseline(k)[2],1)
    for x in trials:x['other']=start['other']+x['other']
    print(k,start['tag'],flush=True)
    return trials
if __name__=='__main__':
    src=local(sys.argv[1])
    trials={k:tables(src,k) for k in REFERENCE}
    scan=run(local(read(src/'run.json')['engine']),trials,'local')
    write(scan/'seed.json',dict(source=src.name,delta=1))
