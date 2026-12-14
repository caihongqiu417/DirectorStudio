"""Use the same EX3 reader. The receipt names an additional axis fit."""
from pathlib import Path
import sys,hashlib,shutil,json
HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent))
from clavicle.player import BASE,local,require,sha,read,write,extend,replace,document,module,integrate
from clavicle import player
AREA=BASE/'cuffhost'

def probe():
    return replace(player.probe(),'plan.parent.StartsWith("EX2.")','plan.parent.StartsWith("EX3.")')

def prepare(job,fixtures,replay):
    m=read(fixtures/'report.json')
    original=local(BASE/'exchangehost',m['source'])
    control=local(BASE/'clavicle',m['control'])
    plans=local(BASE/'cufffit',m['plan'])
    (job/'parent').mkdir()
    jobs=[]
    for i,r in enumerate(m['records']):
        path=fixtures/f'{i}.directorpack'
        prior=control/path.name
        plan=plans/f'{i}.twist.json'
        require(sha(original/path.name)==r['source'] and sha(path)==r['signature'] and
            r['residual']==dict(copy=sha(prior),axis=sha(plan)) and read(plan)['copy']==sha(prior),'Unbound arm plan')
        a,b,c=document(original/path.name),document(prior),document(path)
        old=b['handoffs'][0].pop('holdTrack')
        prefix,token,data=c['handoffs'][0].pop('holdTrack').split('.',2)
        require(a==b==c and prefix=='EX3' and token==r['token']==hashlib.sha256(data.encode()).hexdigest(),
                'Outside edit or changed token')
        patch=json.loads(data)
        source=json.loads(old[69:])
        require(patch.pop('residual')==r['residual'] and r['changed']==[k['tick'] for k in patch['keys']],'Wrong base')
        changed=[]
        for x,y in zip(source['keys'],patch['keys'],strict=True):
            if x==y:continue
            require(x['give']['lift'] and x['tick']>patch['link']['frame'],'Unexpected change')
            changed.append(x['tick'])
            for field in ('nextAq','nextBq'):y['give'][field]=x['give'][field]
        require(patch==source and changed==r['corrected'],'Outside arm rotation')
        saved=job/path.name
        shutil.copyfile(path,saved)
        shutil.copyfile(original/f'{i}.plan.json',job/f'{i}.plan.json')
        write(job/f'{i}.cover.json',dict(parent=old,first=min(r['pivot']),last=max(r['pivot'])))
        jobs.append(dict(file=str(saved),label=str(i),single=True,surfaces=True,lengths=r['changed']))
    write(job/'input.json',dict(jobs=jobs))
    write(job/'selection.json',dict(build=fixtures.name,manifest=sha(fixtures/'report.json')))

check=extend(player.base.check,AREA=AREA,module=module,probe=probe)
run=extend(player.base.run,AREA=AREA,module=module,probe=probe,check=check,prepare=prepare,integrate=integrate)
if __name__=='__main__':
    if sys.argv[1]=='verify':check(local(AREA,sys.argv[2]))
    else:run(local(AREA,sys.argv[1]),local(BASE/'terrain',sys.argv[2]))
