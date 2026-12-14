"""Check which native pose changes the recorded EX1 intervention actually caused."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import tempfile
from scan import layout,sample,save,need,vec,distance,np
from report import angle,orientation,extrema


def intervention(source,before,after):
    layout(before)
    layout(after)
    derived=json.loads(json.dumps(after))
    blob=derived['handoffs'][0].pop('holdTrack','')
    need(blob.startswith('EX1.') and len(blob)>69 and blob[68]=='.','Missing EX1 change')
    need(derived==before,'A second field changed in the project')
    text=blob[69:]
    need(sha256(text.encode()).hexdigest()==blob[4:68],'Track digest mismatch')
    track=json.loads(text)
    need(track['schema']=='cine/exchange@1' and track['source']==source['copy']
         and track['world']==source['files']['world.json'] and track['states']==source['files']['states.json'],
         'Track belongs to a different source')
    ticks=[v['tick'] for v in track['keys']]
    cue=before['handoffs'][0]
    need(ticks and ticks==sorted(set(ticks)) and all(type(t) is int and
         cue['carryStart']<=t<before['duration'] and t!=cue['frame'] and
         (cue['carryEnd']<0 or t<cue['carryEnd']) for t in ticks),'Invalid edit range')
    return track


def compare(original,candidate):
    stamp,doc,prior,old=original
    copy,project,updated,world=candidate
    track=intervention(stamp,doc,project)
    cue,order,roles=layout(doc)
    keys={f['tick']:f for f in track['keys']}
    need(copy['files']['digits.bin']==stamp['files']['digits.bin'],'Digit topology changed')
    rows=[]
    for t,(b,c,w,u) in enumerate(zip(prior,updated,old['frames'],world['frames'],strict=True)):
        p,q=b['row'],c['row']
        key=keys.get(t)
        active={roles[name]:key[record] for name,record in [('giver','give'),('receiver','take')]
                if key and key[record]['active']}
        need(not key or (active and key['owner']==p['owner']),'Owner or active arm mismatch')
        positions=[]
        shifts=[]
        turns=[]
        unchecked=[]
        for i,(h,v) in enumerate(zip(p['hands'],q['hands'],strict=True)):
            if i not in active:
                if v!=h or c['pads'][i]!=b['pads'][i]:unchecked.append(i)
                continue
            patch=active[i]
            for data,field,expected in [(b['shoulders'][i],'a',False),(b['elbows'][i],'b',False),
                (h['wrist'],'c',False),(c['elbows'][i],'nextB',True),(v['wrist'],'nextC',True)]:
                mm=distance(vec(data),vec(patch[field])*[-1.,1.,1.])
                if expected:positions.append(mm)
                else:need(mm<.001,('Control does not match key',t,field,mm))
            turns.append(angle(orientation(h['rotation']),orientation(v['rotation'])))
            shifts.append(distance(vec(h['wrist']),vec(v['wrist'])))
        rows.append(dict(tick=t,active=list(active),unexpectedHands=unchecked,
            propMm=distance(vec(p['position']),vec(q['position'])),
            propDeg=angle(orientation(p['rotation']),orientation(q['rotation'])),
            ownerSame=p['owner']==q['owner'],scaleSame=p['scale']==q['scale'],
            worldSame=w==u,meshSame=b['geometry']==c['geometry'],targetErrorMm=max(positions,default=0.),
            wristTurnDeg=max(turns,default=0.),wristShiftMm=max(shifts,default=0.)))
    return dict(original=stamp,candidate=copy,plan=track['plan'],keys=list(keys),
        propChanged=[r['tick'] for r in rows if r['propMm']>.001 or r['propDeg']>.001 or not r['scaleSame']],
        ownerChanged=[r['tick'] for r in rows if not r['ownerSame']],
        outside=[r['tick'] for r in rows if not r['active'] and not(r['worldSame'] and r['meshSame'])],
        unexpectedHands=[r['tick'] for r in rows if r['unexpectedHands']],
        peak=extrema(rows,('propMm','propDeg','wristShiftMm','wristTurnDeg','targetErrorMm')),rows=rows)


if __name__=='__main__':
    cli=argparse.ArgumentParser(description=__doc__)
    for k in ('before','after','target'):cli.add_argument(k,type=Path)
    cli.add_argument('keys',nargs='*')
    arg=cli.parse_args()
    out=Path(tempfile.mkdtemp(prefix='compare-',dir=arg.target))
    print(out,flush=True)
    for k in arg.keys or ['0','1']:
        need(k.isascii() and k.isdigit(),'Numeric sample label required')
        info=compare(sample(arg.before,k),sample(arg.after,k))
        save(out/(k+'.json'),info)
        print(k,{f:v for f,v in info.items() if f not in ('original','candidate','rows','keys','plan')})
