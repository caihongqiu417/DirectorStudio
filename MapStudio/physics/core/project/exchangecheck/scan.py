"""Replay a saved four-hand capture. This script does not start a player."""
import argparse
from contextlib import ExitStack
import gzip
import io
from itertools import combinations
import json
import os
from pathlib import Path
import struct
import subprocess
import sys
import tempfile
import zipfile

for key in ('OPENBLAS_NUM_THREADS','OMP_NUM_THREADS','MKL_NUM_THREADS','NUMEXPR_NUM_THREADS'):
    os.environ[key]='1'
here=Path(__file__).resolve().parent
sys.path.insert(0,str(here.parent/'holdmeasure'))
from measure import Frame,tool,DOTNET,read,save,sha,need,vec,socket,distance,Rotation,np


def document(path):
    with zipfile.ZipFile(path) as z:
        need(z.namelist().count('project.director')==1,'One project expected')
        return json.loads(z.read('project.director'))


def layout(doc):
    cue,=doc['handoffs']
    need(cue['missOnPurpose'] is False,'Intentional miss is not a handover')
    need(cue['giver']!=cue['receiver'] and 0<cue['frame']<doc['duration'],'Invalid handover')
    order=[(cue[r],hand) for r in ('giver','receiver') for hand in ('Right','Left')]
    roles={r:order.index((cue[r],cue[r+'Hand'])) for r in ('giver','receiver')}
    return cue,order,roles


def sample(job,k):
    path=lambda suffix:job/(k+'.'+suffix)
    pack=path('directorpack')
    doc=document(pack)
    cue,order,roles=layout(doc)
    stamp=sha(pack)
    info,=[r for r in read(job/'receipt.json') if r['copy']==stamp]
    need(all(info[field]==doc[field] for field in ('fps','duration')) and info['frame']==cue['frame'],'Timing changed')
    for suffix in ('states.json','world.json','digits.bin','mesh.gz'):
        need(sha(path(suffix))==info['files'][suffix],('Changed file',k,suffix))
    states=read(path('states.json'))['states']
    world=read(path('world.json'))
    n=doc['duration']
    need(n==len(states)==len(world['frames'])==world['duration']==world['checkedReverse']
         and world['fps']==doc['fps'],'Incomplete forward/reverse capture')
    for t,(s,w) in enumerate(zip(states,world['frames'],strict=True)):
        row=s['row']
        need(row['tick']==t==w['tick'] and len(s['pads'])==4 and
             [(h['actor'],h['hand']) for h in row['hands']]==order,('Hands or time',t))
        for role,hand in roles.items():
            pad=s['pads'][hand]
            need(pad['calibrated'],('No calibrated pad',role,t))
            q=Rotation.from_quat([row['rotation'][a] for a in 'xyzw'])
            point=q.apply(vec(row['scale'])*socket(doc,cue,role))+vec(row['position'])
            err=abs(distance(point,vec(pad['point']))-s['give' if role=='giver' else 'take'])
            need(err<.002,('Pad and socket do not agree',t,role,err))
    return info,doc,states,world


def control(prefix,info,states,tail):
    path=Path(str(prefix)+'.directorpack')
    need(sha(path)==info['copy'],'Control package mismatch')
    evidence=read(Path(str(prefix)+tail))
    need(evidence['miss'] is False and evidence['forward']==evidence['backward'][::-1]
         and evidence['forward']==[s['row'] for s in states],'Control differs from sampled states')


def compare_old(stream,t,state,frame):
    header=stream.read(12)
    tick,give,take=struct.unpack('<iff',header)
    need(tick==t and state['give']==give and state['take']==take,('Legacy pads differ',t))
    old=Frame(io.BytesIO(header[:4]+stream.read(len(frame.raw)-4)),t)
    need(old.groups==frame.groups,('Legacy topology changed',t))
    max_mm=0.
    if old.sha!=frame.sha:
        for _,_,parts in frame.groups:
            for _,n,start in parts:
                if n==0:continue
                def vertices(data):
                    return np.frombuffer(data.raw,'<f4',9*n,start).reshape(-1,3).astype(float)
                max_mm=max(max_mm,float(np.linalg.norm(vertices(frame)-vertices(old),axis=1).max())*1000)
    return dict(exact=old.sha==frame.sha,maxMM=max_mm,sha=old.sha)


def analyze(job,k,out,env,info,states,archive=None):
    args=[DOTNET/'dotnet.exe',out/'measure.dll',job/(k+'.states.json'),job/(k+'.digits.bin')]
    rows=[]
    with ExitStack() as stack:
        raw=stack.enter_context(gzip.open(job/(k+'.mesh.gz'),'rb'))
        old=stack.enter_context(Path(str(archive)+'.bin').open('rb')) if archive else None
        proc=stack.enter_context(subprocess.Popen(args,cwd=out,env=env,stdin=subprocess.PIPE,stdout=subprocess.PIPE))
        for t,state in enumerate(states):
            frame=Frame(raw,t)
            need(frame.sha==state['geometry'],('Unbound mesh frame',t))
            legacy=compare_old(old,t,state,frame) if old else None
            proc.stdin.write(struct.pack('<i',len(frame.raw)))
            proc.stdin.write(frame.raw)
            proc.stdin.flush()
            res=json.loads(proc.stdout.readline())
            need(res['tick']==t and len(res['hands'])==4 and
                 [(p['a'],p['b']) for p in res['closest']]==list(combinations(range(5),2)),'Missing pairs')
            for p in res['closest']:
                i,j=p['a'],p['b']
                if j==4:
                    need(abs(p['mm']-res['hands'][i]['skinMm'])<1.e-6,'Digit and whole-hand distance mismatch')
                if p['mm']<16:
                    p['witness']=[frame.face(i,p['i']),frame.face(j,p['j'])]
            res.update(geometry=frame.sha,legacy=legacy)
            rows.append(res)
        proc.stdin.close()
        need(not raw.read(1) and (not old or not old.read(1)),'Trailing samples')
        need(proc.wait()==0,'Geometry scan failed')
    result=dict(schema='cine/exchange-pairs@1',receipt=info,rows=rows)
    with gzip.open(out/(k+'.pairs.json.gz'),'xt',encoding='utf8') as f:
        json.dump(result,f,separators=(',',':'),ensure_ascii=False,allow_nan=False)
    print(k,'geometry',len(rows),'checks',sum(r['checks'] for r in rows),
          'flags',sum(len(r['flags']) for r in rows),flush=True)
    return result


def run(job,target,keys,plain=None,archive=None):
    target.mkdir(parents=True,exist_ok=True)
    out=Path(tempfile.mkdtemp(prefix='audit-',dir=target))
    print(out,flush=True)
    env=tool(out)
    for k in keys:
        need(k.isascii() and k.isdigit(),'Expected numeric capture label')
        info,doc,states,world=sample(job,k)
        source=archive/(k+'-author') if archive else None
        if plain:control(plain/('plain-'+k),info,states,'-read.json')
        if source:control(source,info,states,'.json')
        analyze(job,k,out,env,info,states,source)
    return out


if __name__=='__main__':
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument('job',type=Path)
    cli.add_argument('target',type=Path)
    cli.add_argument('keys',nargs='*')
    cli.add_argument('--plain',type=Path)
    cli.add_argument('--archive',type=Path)
    opt=cli.parse_args()
    run(opt.job.resolve(),opt.target.resolve(),opt.keys or ['0','1'],opt.plain,opt.archive)
