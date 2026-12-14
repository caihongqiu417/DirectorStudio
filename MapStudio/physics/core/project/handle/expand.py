from focus import *

def refine(d,k,out):
    plans=read(out/(k+'.plan.json'))['trials']
    best=next(iter(read(out/'scores.json')[k]))
    item=next(plan for plan in plans if plan['tag']==best)
    a,b=axes(d)
    phi=np.arctan2(np.dot(vec(item['axis']),b),np.dot(vec(item['axis']),a))
    targets=[plans[0],item]
    for angle in (item['angle']*.8,item['angle']):
        for delta in [-67.5,-45,-22.5,22.5,45,67.5]:
            theta=phi+np.deg2rad(delta)
            axis=np.cos(theta)*a+np.sin(theta)*b
            targets.append(dict(tag=f'explore_{angle}_{delta}',keys=[],balance=True,axis=point(axis),
                angle=angle,ticks=item['ticks']))
    return targets

if __name__=='__main__':
    plans={k:refine(d,k,local(sys.argv[2])) for k,d in originals().items()}
    out=run(local(sys.argv[1]),plans,'expand')
    write(out/'scores.json',rank(out))
