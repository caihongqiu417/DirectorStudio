"""World positions from the private Player, pinned to an audited combined capture."""
from player import read,write,local,build,run,digest,PLAYER,sys
import math

def angle(state,joints):
    wrist=state['arm']['wrist']
    u=[wrist[k]-state['arm']['elbow'][k] for k in 'xyz']
    v=[next(j for j in joints if j['id']=='2.0')[k]-wrist[k] for k in 'xyz']
    dot=sum(x*y for x,y in zip(u,v))/(math.hypot(*u)*math.hypot(*v))
    return math.degrees(math.acos(min(1,max(-1,dot))))

def export(audit,out):
    manifest=read(audit/'report.json')
    measured=local(manifest['both'])
    tracks=local(manifest['tracks'])
    actual=read(out/'run.json')
    baseline=read(measured/'run.json')
    assert actual['mode']=='both' and actual['tracks']==tracks.name
    assert actual['nullGfx'] and actual['rewindGeometry'] and actual['binding']['world']
    for key in ['adapter','frozen']:
        assert actual['binding'][key]==baseline['binding'][key]
    results=[]
    for clip in manifest['clips']:
        k=str(clip['i'])
        ref=next(v for v in baseline['inputs'] if v['id']==k)
        new=next(v for v in actual['inputs'] if v['id']==k)
        assert clip['copy']==ref['copy']==new['copy']==digest(PLAYER/(k+'-landing.directorpack'))==digest(out/(k+'.directorpack'))
        assert clip['track']==ref['track']==new['track']==digest(tracks/(k+'.combined.json'))==digest(out/(k+'.combined.json'))
        assert clip['layer']==digest(tracks/(k+'.layer.json'))
        assert ref['states']==digest(measured/(k+'.states.json'))==new['states']==digest(out/(k+'.states.json'))
        assert new['native']==digest(out/(k+'.native.json'))
        native=read(out/(k+'.native.json'))['frames']
        states=read(out/(k+'.states.json'))['states']
        plan=read(tracks/(k+'.layer.json'))
        assert plan['copy']==clip['copy'] and len(native)==len(states)==plan['duration']==clip['frames']
        worst=0
        for t,(row,s) in enumerate(zip(native,states,strict=True)):
            assert row['tick']==t==s['row']['tick']
            expected=[j['id'] for j in s['fingers']['joints']]
            assert [j['id'] for j in row['joints']]==expected and len(set(expected))==15
            assert all(math.isfinite(j[d]) for j in row['joints'] for d in 'xyz')
            hand=next(h for h in s['row']['hands'] if h['hand']==plan['side'] and h['actor']==plan['actor'])
            worst=max(worst,abs(angle(s,row['joints'])-hand['bend']))
        assert worst<.001,worst
        data=dict(schema='cine/world-digits@1',copy=clip['copy'],track=clip['track'],layer=clip['layer'],
            actor=plan['actor'],side=plan['side'],fps=plan['fps'],duration=plan['duration'],frames=native)
        results.append((k,data,dict(id=k,copy=new['copy'],track=new['track'],states=new['states'],
            native=new['native'],maxMiddleAngleError=worst)))
    reports=[]
    for k,data,record in results:
        dst=out/(k+'.joints.json')
        write(dst,data)
        reports.append(dict(**record,sha=digest(dst)))
        print(dst, reports[-1],flush=True)
    write(out/'report.json',dict(audit=audit.name,source=measured.name,tracks=tracks.name,clips=reports))

if __name__=='__main__':
    audit=local(sys.argv[1])
    tracks=local(read(audit/'report.json')['tracks'])
    dest=local(sys.argv[2]) if len(sys.argv)>2 else run(build(world=True),'both',tracks)
    export(audit,dest)
