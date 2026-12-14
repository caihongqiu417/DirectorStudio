"""EX3 adapter for one reversible local CPU playback in the private player."""
import sys,json,shutil,hashlib
from pathlib import Path
from types import FunctionType
HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent))
from swivel import player as base
from swivel.player import BASE,replace,require,read,write,local,sha,document
AREA=BASE/'clavicle'

def integrate(contact,playback):
    a,b=base.integrate(contact,playback)
    key='item.holdTrack.StartsWith("EX2.",StringComparison.Ordinal)'
    return a,replace(b,key,key+'||item.holdTrack.StartsWith("EX3.",StringComparison.Ordinal)')

def module():
    text=base.module()
    changes=[
        ('public Vector3 a,b,c,nextB,nextC;','''public Vector3 a,b,c,nextB,nextC,baseP,nextA;
        public Quaternion baseQ,nextBaseQ;
        public bool lift;'''),
        ('asset,parent,parentPlan,parentWorld;','asset,parent,parentPlan,parentWorld,control,shoulder;'),
        ('bool pivot=text.StartsWith("EX2.",StringComparison.Ordinal);','''bool lift=text.StartsWith("EX3.",StringComparison.Ordinal);
        bool pivot=lift||text.StartsWith("EX2.",StringComparison.Ordinal);'''),
        ('p==null||p.schema!=(pivot?', '''p==null||(lift&&(!HoldDigest(p.control)||!HoldDigest(p.shoulder)))||
           p.schema!=(lift?"cine/clavicle@1":pivot?'''),
        ('if(!p.active)return true;','''if(!p.active)return !p.lift;
        if(p.lift&&(!ValidRotation(p.baseQ)||!ValidRotation(p.nextBaseQ)||
           !(Quaternion.Angle(FixAngle(p.baseQ),FixAngle(p.nextBaseQ))<=2.01f)||
           !((p.nextA-p.a).magnitude<=.00601f)||
           !(Mathf.Abs((p.a-p.baseP).magnitude-(p.nextA-p.baseP).magnitude)<.00001f)))return false;'''),
        ('(p.nextB-p.a).magnitude','(p.nextB-(p.lift?p.nextA:p.a)).magnitude'),
        ('!ValidArm(k.take)||','!ValidArm(k.take)||k.take.lift||(k.give.lift&&(!lift||k.tick<=p.link.frame))||'),
        ('return HoldNear(arm.shoulder.position,FixPoint(patch.a))','''return (!patch.lift||(arm.shoulder.parent!=null&&
            HoldNear(arm.shoulder.parent.position,FixPoint(patch.baseP))&&Fits(arm.shoulder.parent.rotation,patch.baseQ)))&&
            HoldNear(arm.shoulder.position,FixPoint(patch.a))'''),
        ('public Quaternion a,b,c;','public Quaternion a,b,c,baseRotation;'),
        ('rig=arm;a=arm.shoulder.localRotation;', '''rig=arm;
            baseRotation=arm.shoulder.parent!=null?arm.shoulder.parent.localRotation:Quaternion.identity;
            a=arm.shoulder.localRotation;'''),
        ('rig.shoulder.localRotation=a;', '''if(rig.shoulder.parent!=null)rig.shoulder.parent.localRotation=baseRotation;
            rig.shoulder.localRotation=a;'''),
        ('arm.shoulder.rotation=FixAngle(patch.nextAq);','''if(patch.lift){
            arm.shoulder.parent.rotation=FixAngle(patch.nextBaseQ);
            if(!HoldNear(arm.shoulder.position,FixPoint(patch.nextA)))return false;
        }
        arm.shoulder.rotation=FixAngle(patch.nextAq);''')
    ]
    for old,new in changes:text=replace(text,old,new)
    return text

def probe():
    s=replace(base.probe(),'tape.StartsWith("EX2.")','tape.StartsWith("EX3.")')
    return replace(s,'plan.parent.StartsWith("EX1.")','plan.parent.StartsWith("EX2.")')

def prepare(job,fixtures,replay):
    m=read(fixtures/'report.json')
    original=local(BASE/'exchangehost',m['source'])
    control=local(BASE/'swivel',m['control'])
    plans=local(AREA,m['plan'])
    (job/'parent').mkdir()
    jobs=[]
    for i,r in enumerate(m['records']):
        path=fixtures/f'{i}.directorpack'
        prior=control/path.name
        plan=plans/f'{i}-small.json'
        require(sha(original/path.name)==r['source'] and sha(path)==r['signature'] and sha(prior)==r['control']
            and sha(plan)==r['shoulder'] and read(plan)['proof']['copy']==r['control'],'Unbound shoulder plan')
        a,b,c=document(original/path.name),document(prior),document(path)
        old=b['handoffs'][0].pop('holdTrack')
        prefix,token,data=c['handoffs'][0].pop('holdTrack').split('.',2)
        require(a==b==c and prefix=='EX3' and token==r['token']==hashlib.sha256(data.encode()).hexdigest(),
                'Outside edit or changed token')
        patch=json.loads(data)
        require(patch['schema']=='cine/clavicle@1' and all(patch[f]==r[f] for f in ('control','shoulder','parent','source'))
                and r['changed']==[k['tick'] for k in patch['keys']]
                and r['lift']==[k['tick'] for k in patch['keys'] if k['give'].get('lift')]==read(plan)['data']['changed'],
                'Intervention mismatch')
        saved=job/path.name
        shutil.copyfile(path,saved)
        shutil.copyfile(original/f'{i}.plan.json',job/f'{i}.plan.json')
        write(job/f'{i}.cover.json',dict(parent=old,first=min(r['pivot']),last=max(r['pivot'])))
        jobs.append(dict(file=str(saved),label=str(i),single=True,surfaces=True,lengths=r['changed']))
    write(job/'input.json',dict(jobs=jobs))
    write(job/'selection.json',dict(build=fixtures.name,manifest=sha(fixtures/'report.json')))

def extend(func,**values):
    require(set(values)<=set(func.__code__.co_names),'Player interface changed')
    return FunctionType(func.__code__,dict(func.__globals__,**values))

check=extend(base.check,AREA=AREA,module=module,probe=probe)
run=extend(base.run,AREA=AREA,module=module,probe=probe,check=check,prepare=prepare,integrate=integrate)
if __name__=='__main__':
    if sys.argv[1]=='verify':check(local(AREA,sys.argv[2]))
    else:run(local(AREA,sys.argv[1]),local(BASE/'terrain',sys.argv[2]))
