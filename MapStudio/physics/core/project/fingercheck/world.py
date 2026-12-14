"""Check the capture receipt and isolate changed joints against the archived body."""
from verify import Path,sys,sha,read,save,need,quat,vec,np
from skin import Rotation

def compare(job,base,pred,out,k):
    get=lambda root,ext:root/(k+'.'+ext)
    receipt=read(job/'receipt.json')
    need(receipt['source']==pred.name,'unexpected target directory')
    for ext in ['digits.bin','directorpack','fit.json','plan.json','target.json','states.json','mesh.gz','world.json']:
        path=get(job,ext)
        need(receipt['files'][path.name]==sha(path),('stale capture',path.name))
    scan=read(get(out,'native.json'))
    for ext,key in [('mesh.gz','mesh'),('target.json','target'),('states.json','states'),('directorpack','copy')]:
        need(scan[key]==receipt['files'][k+'.'+ext],'stale measurement')
    plan=read(get(pred,'target.json'))
    need(sha(get(pred,'target.json'))==scan['target'],'stale plan')
    need(sha(get(base,'world.json'))==plan['source']['world.json'],'base changed')
    old,new=[read(get(p,'world.json')) for p in (base,job)]
    n=len(plan['frames'])
    need(old['duration']==new['duration']==new['checkedReverse']==old['checkedReverse']==n,'reverse proof')
    need(old['fps']==new['fps'] and len(old['frames'])==len(new['frames'])==n,'timing')
    errors=[]
    changed=[]
    untouched=0
    for t,(a,b,key)in enumerate(zip(old['frames'],new['frames'],plan['frames'])):
        need(a['tick']==b['tick']==key['tick']==t,'order')
        if not key['joints']:
            need(a==b,'world changed outside range')
            untouched+=sum(len(s['joints'])for s in a['actors'])
            continue
        changed.append(t)
        rotations={j['id']:quat(j['delta'])for j in key['joints']}
        for p,q in zip(a['actors'],b['actors'],strict=True):
            need(p['id']==q['id'],'cast changed')
            if p['id']!=plan['actor']:
                need(p==q,'unrelated actor changed')
                untouched+=len(p['joints'])
                continue
            original={j['name']:j for j in p['joints']}
            actual={j['name']:j for j in q['joints']}
            need(original.keys()==actual.keys(),'rig layout')
            names=set()
            for d,name in enumerate(['Thumb','Index']):
                parent=Rotation.identity()
                translation=np.zeros(3)
                for i in range(3):
                    joint=plan['side']+name+str(i+1)
                    names.add(joint)
                    src=original[joint]
                    dst=actual[joint]
                    need(src['source']==dst['source'],'bone changed')
                    pos=vec(src['position'])
                    rot=quat(src['rotation'])
                    predicted=parent.apply(pos)+translation
                    q1=parent*rot*rotations[f'{d}.{i}']
                    err=float(np.linalg.norm(predicted-vec(dst['position']))*1000)
                    angle=float(np.degrees((q1.inv()*quat(dst['rotation'])).magnitude()))
                    need(err<.01 and angle<.001,('joint mismatch',t,joint,err,angle))
                    errors.append(dict(tick=t,joint=joint,mm=err,degrees=angle))
                    parent=q1*rot.inv()
                    translation=predicted-parent.apply(pos)
            for name in original.keys()-names:
                need(original[name]==actual[name],('other joint changed',t,name))
                untouched+=1
    need(len(errors)==len(changed)*6 and changed,'no changed chain')
    result=dict(receipt=sha(job/'receipt.json'),measurement=sha(get(out,'native.json')),
                checkedReverse=n,unchangedJoints=untouched,adjustedJoints=len(errors),frames=changed,
                worldMaxMm=max(x['mm']for x in errors),worldMaxDegrees=max(x['degrees']for x in errors))
    print(k,result,flush=True)
    save(get(out,'worldcheck.json'),dict(**result,errors=errors))

if __name__=='__main__':
    for k in sys.argv[5:] or ['0','1']:
        need(k.isdigit() and k.isascii(),'clip index')
        compare(*(Path(x).resolve(strict=True)for x in sys.argv[1:5]),k)
