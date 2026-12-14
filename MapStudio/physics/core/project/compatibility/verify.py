"""Check full saved clips, probe keys and package resources without Unity."""
import json
import math
from pathlib import Path
import sys
from audit import read_pack, player


def angle(a,b):
    components='xyzw'
    unit=lambda q: math.sqrt(sum(q[c]**2 for c in components))
    dot=abs(sum(a[c]*b[c] for c in components)/(unit(a)*unit(b)))
    return math.degrees(2*math.acos(min(1,dot)))


def count_unknown(x):
    if isinstance(x,dict):
        return int('auditExtension' in x)+sum(count_unknown(y) for y in x.values())
    if isinstance(x,list):
        return sum(count_unknown(y) for y in x)
    return 0


def verify(work):
    def load(name):
        return json.loads((work/(name+'.json')).read_text('utf8'))
    assert load('run')['nullGfx'] and load('run')['unchanged']
    states=load('states')['results']
    expected={j['name']:j['expected'] for j in load('input')['jobs']}
    assert {r['name']:r['accepted'] for r in states}==expected
    assert not expected['0-unknown'] and not expected['0-unused']
    report={'states':states,'cases':[],'frames':0}
    for name,accepted in expected.items():
        if not accepted:
            continue
        a,b=[work/(name+suffix+'.directorpack') for suffix in ('','-resaved')]
        before,after=read_pack(a),read_pack(b)
        original,reopened=[json.loads(pack['project.director']) for pack in (before,after)]
        first,second=load(name),load(name+'-resaved')
        assert first==second
        assert first['fps']==original['fps']
        assert [row['tick'] for row in first['rows']]==list(range(original['duration']))
        report['frames']+=len(first['rows'])
        assert {k:v for k,v in before.items() if k.startswith(('Models/','Motions/'))}=={
            k:after[k] for k in before if k.startswith(('Models/','Motions/'))}
        info={
            'name':name,'sha256':[player.sha(f) for f in (a,b)],
            'bytes':[f.stat().st_size for f in (a,b)],
            'filesAdded':sorted(set(after)-set(before)),
            'filesRemoved':sorted(set(before)-set(after)),
            'filesChanged':sorted(k for k in before.keys() & after.keys() if before[k]!=after[k]),
            'documentChanges':sorted(k for k in original.keys() | reopened.keys() if original.get(k)!=reopened.get(k)),
            'actors':[[a['asset'] for a in doc['actors']] for doc in (original,reopened)],
            'fps':first['fps'],'frames':len(first['rows']),'measuredRowsEqual':first==second,
            'mapped':first['mapped'],'children':first['descendants'],'gripFingers':first['hands'],
            'unknownFields':[count_unknown(doc) for doc in (original,reopened)]
        }
        for actor in reopened['actors']:
            if actor['asset'].startswith('castglb:'):
                digest=actor['asset'].split(':')[1]
                key='Models/'+digest+'.glb'
                assert key in after and any(cfg['asset']==actor['asset'] for cfg in reopened['importedCast'])
        assert info['filesChanged']==['package.sha256','project.director','作品说明.txt']
        assert original['publication']==reopened['publication']
        if name.endswith('-extended'):
            assert info['unknownFields']==[6,0]
            assert info['filesRemoved']==['Credits/Independent.txt']
            notes=reopened['publication']['notes']
            assert notes[-1]['text'].encode()==after['Credits/作者附录-%03d.txt'%len(notes)]
            off,on=first['disabled'],first['enabled']
            tick=on['tick']
            base=load(name.replace('-extended','-base'))
            assert off==base['rows'][tick] and on==first['rows'][tick]
            assert [r['tick'] for r,s in zip(first['rows'],base['rows']) if r!=s]==[tick]
            angles={role:angle(off[role],on[role]) for role in ['arm','forearm','wrist']}
            assert all(abs(x-y)<.001 for x,y in zip(angles.values(),(7,11,20)))
            assert first['hands']==5 and len(off['fingers'])>=15 and on['fingers']==off['fingers']
            joints=next(pose['joints'] for actor in reopened['actors'] for pose in actor['poses']
                        if pose['id']=='audit-local-pose')
            assert len(joints)==6 and not any(j['joint'] in first['mapped'] for j in joints[3:])
            info['testKey']={'tick':tick,'localDegrees':angles,'ignored':[j['joint'] for j in joints[3:]],
                             'changedDescendants':sum(a!=b for a,b in zip(on['fingers'],off['fingers'])),
                             'publicationNotePreserved':True}
        else:
            assert info['unknownFields']==[0,0] and not info['filesRemoved']
        report['cases'].append(info)
    return report


if __name__=='__main__':
    work=Path(sys.argv[1]).resolve(strict=True)
    result=verify(work)
    dest=work/'report.json'
    if dest.exists():
        assert json.loads(dest.read_text('utf8'))==result
    else:
        player.write(dest,result)
    print(dest,'cases',len(result['cases']),'frames',result['frames'])
