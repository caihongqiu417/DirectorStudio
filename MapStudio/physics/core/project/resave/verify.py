"""Cross-check history, package contents, poses and final triangle measurements offline."""
from pathlib import Path
from zipfile import ZipFile
import argparse
import hashlib
import json
import math


def check(ok, what):
    if not ok:
        raise ValueError(str(what))


def read(f):
    return json.loads(f.read_bytes())


def lines(f):
    return [json.loads(row) for row in f.read_bytes().splitlines()]


def sha(f):
    with f.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def package(f):
    with ZipFile(f) as z:
        manifest=z.read('package.sha256').decode('utf8').splitlines()
        entries=dict(reversed(row.split('  ',1)) for row in manifest)
        check(len(entries)==len(manifest)==len(z.namelist())-1,'Package entry count')
        for name,digest in entries.items():
            with z.open(name) as stream:
                check(hashlib.file_digest(stream,'sha256').hexdigest()==digest, name)
        return json.loads(z.read('project.director')),entries


def checkpoint(row):
    return {k:row[k] for k in ['linked','active','path','title','dirty','revision','frame','undo','redo','points']}


def inspect(job, i, guard, raw, linked, fixture):
    check(sha(job/'Assembly-CSharp.dll')==read(job/'build.json')['assembly'],job)
    check(sha(job/'player.log')==read(job/'finished.json')['log'],job)
    log=(job/'player.log').read_text('utf8')
    check('NullGfxDevice' in log and 'READBACK_COMPLETE' in log,job)
    rows=lines(job/f'{i}.history.jsonl')
    h={v['op']:v for v in rows}
    check(len(h)==len(rows)==39,'Incomplete scenario')
    base=h['open']
    protected=sha(fixture/f'{i}.directorpack')
    check(sha(job/f'{i}-restored.directorpack')==protected==base['original'],'Restored package')
    check(checkpoint(base)==checkpoint(h['cancel-save'])==checkpoint(h['cancel-as']),'Dialog cancelled')
    check(checkpoint(h['restore'])==checkpoint(h['bad-package'])==checkpoint(h['fail-package']),'Package rollback')
    check('已改变' in h['bad-package']['status'] and '试验中断' in h['fail-package']['status'],'Wrong failure')
    for operation in ['refuse-source','refuse-local','refuse-extension','refuse-edited']:
        check(h[operation]['original']==protected and h[operation]['local']==base['local'],operation)
    for op,counts in {'key':(2,0),'undo-key':(1,1),'redo-key':(2,0),'restore':(0,2),'return-edits':(2,0),
                      'open-pack':(0,0),'clean-history':(0,0),'new-edit':(1,0),'new-undo':(0,1),
                      'new-redo':(1,0),'as-undo':(0,2),'as-redo':(2,0),'ordinary-open':(0,0)}.items():
        check((h[op]['undo'],h[op]['redo'])==counts,op)
    # Full() seeks to the cue at the end of the two directional measurements.
    check(h['open-pack']['frame']==0 and
          dict(checkpoint(h['open-pack']),frame=24)==checkpoint(h['clean-history']),'Old history leaked')
    check(h['pack']['linked'] and not h['pack']['active'] and '只保存普通动作' in h['pack']['status'],'Downgrade')
    active={'open','cancel-save','cancel-as','refuse-source','refuse-local','refuse-extension','undo-title',
            'restore','bad-package','fail-package','pack-restored','back-linked','before-plain-switch'}
    if guard:
        active.update(['save-linked','save-undo','fail-plain','race'])
    moved={'key','redo-key','pack','refuse-edited','return-edits','open-pack','clean-history','new-undo',
           'save-edited','save-redo','save-as','as-redo'}
    expected=.1 if i==0 else -.1
    for row in rows:
        op=row['op']
        check(row['active']==(op in active),op)
        check([x['tick'] for x in row['points']]==[24,36,39,44],'Observation window')
        if guard:
            check(row['original']==protected and row['local']==base['local'],op+' protected copies')
        for point in row['points']:
            tick=point['tick']
            ref=(linked if op in active else raw)[tick]
            check(point['arm']==ref['arm'] and point['fingers']==ref['fingers'],op+' visible poses')
            for key in ['position','authored']:
                p=ref['row'][key].copy()
                if op in moved and tick==44:
                    p['x']+=expected
                check(math.dist(list(point[key].values()),list(p.values()))<1e-6,op+' prop')
    check(h['save-as']['extension']=='director' and not h['save-as']['linked'],'SaveAs')
    check(h['ordinary-save']['extension']=='' and h['ordinary-save']['path']==h['save-as']['path'],'Plain save')
    check(h['ordinary-open']['title']==h['pack']['title'] and not h['ordinary-open']['dirty'],'Title')
    source_ok=sha(job/f'{i}.directorpack')==protected
    local_ok=h['overwrite-local']['local']==base['local']
    plain_ok=checkpoint(h['before-plain-switch'])==checkpoint(h['fail-plain'])
    race_ok=(job/f'{i}-race.director').read_text('utf-8-sig')=='已有作品'
    check(all(ok==guard for ok in [source_ok,local_ok,plain_ok,race_ok]),'Protection result')
    check('试验中断' in h['fail-plain']['status'],'Ordinary switch did not reach the failure')
    if guard:
        check(sha(job/f'{i}-quick.directorpack')==protected,'Ctrl+S linked archive')
        check(h['pack']['extension']=='directorpack' and '普通' in h['pack']['caption'],'Ctrl+S changed')
        check('普通' in h['save-as']['caption'] and h['save-edited']['linked'],'Dialog')
    else:
        check('cineArm' not in read(job/f'{i}-quick.director'),'Legacy Ctrl+S')
    return dict(steps=len(rows),poseChecks=sum(len(r['points']) for r in rows),
                saveExtension=h['save-linked']['extension'],protectedOriginal=source_ok,
                protectedExtraction=local_ok,rollbackPlain=plain_ok,refusedRace=race_ok,
                restoredSha256=protected,history=sha(job/f'{i}.history.jsonl'))


def audit(bridge,guard,delta):
    root=guard.parent.parent
    fixture=root/'bundle'/read(guard/'build.json')['fixtures']
    detail=read(delta/'finished.json')
    check(detail['source']==guard.name and detail['delta']==sha(delta/'delta.jsonl') and
          detail['reference']==sha(root/'combined/before-t3g6pvkq/0.bin'),'Delta provenance')
    probed=lines(delta/'delta.jsonl')
    results=[]
    for i in [0,1]:
        raw,linked=[read(root/'combined'/run/f'{i}.states.json')['states']
                    for run in ['before-t3g6pvkq','both-2z1ihbh5']]
        report=dict(index=i,bridge=inspect(bridge,i,False,raw,linked,fixture),
                    guard=inspect(guard,i,True,raw,linked,fixture))
        edited=guard/f'{i}-edited.directorpack'
        original,base=package(fixture/f'{i}.directorpack')
        doc,assets=package(edited)
        check('cineArm' in original and 'cineArm' not in doc and doc['title']==original['title']+' · 复拍','Doc')
        for name,checksum in base.items():
            if name not in ['project.director','作品说明.txt']:
                check(assets[name]==checksum,name)
        extras=sorted(set(assets)-set(base))
        check(len(extras)==2 and all(s.startswith('Models/') for s in extras),'Actor assets')
        old=read(guard/f'{i}-saveas.director')
        check([k for k in doc if doc[k]!=old[k]]==['props'],'Single-file changes')
        prop=next(p for p in doc['props'] if p['id']==doc['handoffs'][0]['prop'])
        key=next(k for k in prop['motion'] if k['frame']==44)
        check(abs(key['position']['x']-raw[44]['row']['position']['x']-(.1 if i==0 else -.1))<1e-6,'Written key')
        before,after=[read(guard/f'{i}-{name}.states.json')['states'] for name in ['edit','reopen']]
        check(len(before)==len(after)==len(raw)==52,'Frame range')
        for phase in ['edit','reopen']:
            file=f'{i}-{phase}.states.json'
            check(sha(bridge/file)==sha(guard/file),'Different behavior after host change')
        check([t for t in range(52) if before[t]!=raw[t]]==[44],'Unexpected native motion')
        changed=[]
        for t,(a,b) in enumerate(zip(before,after)):
            check([k for k in a if a[k]!=b[k] and k!='geometry']==[],f'Reopen F{t}')
            if a['geometry']!=b['geometry']:
                changed.append(t)
        report.update(pack=sha(edited),bytes=edited.stat().st_size,added=extras,frames=52,
                      changedMotionTicks=[44],changedGeometryHashes=changed)
        if i==0:
            reopened=[x for x in probed if x['op']=='reopened']
            check([x['tick'] for x in reopened]==list(range(52)),'Incomplete delta')
            for x in probed:
                tick=x['tick']
                state=(before if x['op']=='edit' else after)[tick]
                check(state['geometry']==x['sha'],'Delta diverged from trial')
                check(abs(x['maximumMm'][4]-(100 if tick==44 else 0))<.001,'Prop triangle positions')
            peak,tick=max((max(x['maximumMm'][:4]),x['tick']) for x in reopened)
            check(peak<.001,'Unexpected visible drift')
            report.update(maxSkinDeltaMm=peak,peakTick=tick)
        else:
            check(not changed,'Cup changed')
        results.append(report)
    return results


if __name__=='__main__':
    p=argparse.ArgumentParser()
    for key in ['bridge','guard','delta']:
        p.add_argument(key,type=Path)
    args=p.parse_args()
    print(json.dumps(audit(args.bridge,args.guard,args.delta),ensure_ascii=False,indent=2))
