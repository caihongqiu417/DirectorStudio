"""Read a real post-contact Player capture and check its sparse surface stream.

scan(job,k,original,fit) returns JSON-compatible data. The only files created
are in a unique measure-* subdirectory of the given job.
"""
from pathlib import Path
from compression import zstd
from itertools import combinations
import argparse
import hashlib
import json
import os
import struct
import subprocess
import tempfile
import zipfile

import numpy as np
from scipy.spatial.transform import Rotation

HERE=Path(__file__).resolve().parent
DOTNET=Path(os.environ['ProgramFiles'])/'dotnet'
FLIP=np.array([-1.,1.,1.])

def need(value,msg):
    if not value:raise ValueError(msg)

def sha(path):
    with path.open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()

def read(path):return json.loads(path.read_bytes())

def save(path,value):
    with path.open('x',encoding='utf8') as f:
        json.dump(value,f,ensure_ascii=False,allow_nan=False,separators=(',',':'))

def vec(p):return np.array([p[k] for k in 'xyz'],dtype='f8')
def distance(a,b):return float(np.linalg.norm(a-b)*1000)

def tool(out):
    def current(folder):
        return max((p for p in folder.glob('10.*') if '-' not in p.name),
                   key=lambda p:tuple(map(int,p.name.split('.'))))
    runtime=current(DOTNET/'shared/Microsoft.NETCore.App')
    sdk=current(DOTNET/'sdk')
    env={**os.environ,'DOTNET_CLI_HOME':str(out),'DOTNET_PROCESSOR_COUNT':'1',
         'TEMP':str(out),'TMP':str(out),'MAP_DIST':str(out),'DOTNET_CLI_TELEMETRY_OPTOUT':'1',
         'DOTNET_SKIP_FIRST_TIME_EXPERIENCE':'1','CUDA_VISIBLE_DEVICES':'-1'}
    refs=[f'-r:"{f}"' for f in sorted(runtime.glob('*.dll')) if
          f.name.startswith(('System.','mscorlib.','netstandard.')) and 'Native' not in f.name]
    with (out/'refs.rsp').open('x',encoding='utf8') as f:f.write('\n'.join(refs))
    subprocess.run([DOTNET/'dotnet.exe',sdk/'Roslyn/bincore/csc.dll','-nologo','-noconfig',
        '-nostdlib+','-optimize+','-parallel-','-main:AllPairs','-out:measure.dll','@refs.rsp',
        HERE.parent/'sweep/Linear.cs',HERE.parent/'gripcheck/Distance.cs',HERE/'AllPairs.cs'],
        cwd=out,env=env,check=True)
    save(out/'measure.runtimeconfig.json',dict(runtimeOptions=dict(tfm='net10.0',
        framework=dict(name='Microsoft.NETCore.App',version=runtime.name))))
    return env

class Frame:
    def __init__(self,f,tick):
        self.raw=bytearray()
        def block(size):
            need(0<=size<=128*1024*1024 and len(self.raw)+size<=128*1024*1024,('frame size',tick))
            b=f.read(size)
            need(len(b)==size,('truncated geometry',tick))
            self.raw.extend(b)
            return b
        def integer():return struct.unpack('<i',block(4))[0]
        need(integer()==tick,('missing or out of order',tick))
        self.groups=[]
        for index in range(5):
            start=len(self.raw)
            parts=[]
            count=integer()
            need(0<count<=65536,('missing group',tick,index))
            for _ in range(count):
                name=block(integer()).decode('utf8')
                n=integer()
                need(n>=0,'negative face count')
                parts.append((name,n,len(self.raw)))
                block(36*n)
            self.groups.append((start,len(self.raw),parts))
        self.sha=hashlib.sha256(self.raw).hexdigest()

    def face(self,channel,index):
        for label,n,off in self.groups[channel][2]:
            if 0<=index<n:
                v=np.frombuffer(self.raw,dtype='<f4',count=9,offset=off+index*36).reshape(3,3)
                return dict(material=label,vertices=v.tolist())
            index-=n
        raise ValueError('face index')

def unchanged_hands(old,new,shift,tick):
    peak=0.
    for group,(i,j,parts) in enumerate(old.groups):
        need(new.groups[group]==(i,j,parts),('changed topology',tick,group))
        if group!=4:
            need(memoryview(old.raw)[i:j]==memoryview(new.raw)[i:j],('changed hand vertices',tick,group))
            continue
        for _,n,off in parts:
            if n==0:continue
            def xyz(frame):return np.frombuffer(frame.raw,dtype='<f4',count=n*9,offset=off).reshape(-1,3).astype(float)
            error=float(np.linalg.norm(xyz(new)-xyz(old)-shift,axis=1).max()*1000)
            need(error<.001,('prop is not a rigid translation',tick,error))
            peak=max(error,peak)
    return peak

def socket(doc,cue,role):
    item,=[p for p in doc['props'] if p['id']==cue['prop']]
    name=cue[role+'PalmSocket']
    for record in item['sockets']:
        if name and record['id']==name:return vec(record['position'])
    return vec(cue['gripLocal' if role=='giver' or not cue['separateGrips'] else 'receiverGripLocal'])

def verify_state(before,after,item,tick):
    old,new=before['row'],after['row']
    need(tick==old['tick']==new['tick']==item['tick'],('state order',tick))
    for field in ['arm','pads','fingers','elbows','shoulders']:
        need(before[field]==after[field],('changed performer',tick,field))
    for field in old:
        if field!='position':need(old[field]==new[field],('changed playback field',tick,field))
    delta=np.array(item['delta'],dtype=float)*FLIP
    need(delta.shape==(3,) and np.isfinite(delta).all(),'invalid offset')
    need(distance(vec(old['position']),np.array(item['position'])*FLIP)<.001,('source pose',tick))
    actual=vec(new['position'])-vec(old['position'])
    need(distance(actual,delta)<.001,('unexpected offset',tick))
    if not np.any(delta):need(before==after,('changed outside plan',tick))
    return actual

def metadata(k,job,original,fit):
    manifest,=[r for r in read(original/'verified.json') if r['label']==k]
    archive=(original.parent/manifest['mesh']).resolve(strict=True)
    need(archive.parent==original.parent and archive.name.startswith('mesh-'),'source archive')
    source=read(archive/'run.json')['inputs'][k]
    binding=read(fit/'binding.json')[k]
    need(sha(fit/(k+'.plan.json'))==binding['plan'] and
         sha(fit/(k+'.scan.json'))==binding['scan'],'fit digest')
    plan=read(fit/(k+'.plan.json'))
    predicted=read(fit/(k+'.scan.json'))
    need(plan['previewOnly'] and plan['vertices']==source['vertices']==predicted['original'] and
         predicted['candidate']==binding['candidate'] and predicted['plan']==binding['plan'],'preview mismatch')
    def same(name,locations,digest):
        for p in locations:need(sha(p/(k+'.'+name))==digest,('file changed',p,name))
    same('directorpack',[original,archive],binding['copy'])
    need(binding['copy']==manifest['copy']==source['copy']==plan['copy']==predicted['copy'],'wrong project')
    same('states.json',[original,archive],binding['states'] if 'states'in binding else plan['states'])
    need(plan['states']==manifest['states']==source['states']==predicted['states'],'state binding')
    labels=original/(k+'.digits.bin')
    need(sha(labels)==sha(archive/(k+'.digits.bin')),'finger labels')
    for suffix,expected in [('directorpack',binding['copy']),('digits.bin',sha(labels))]:
        if (job/(k+'.'+suffix)).exists():same(suffix,[job],expected)
    with zipfile.ZipFile(original/(k+'.directorpack')) as f:doc=json.loads(f.read('project.director'))
    states=read(original/(k+'.states.json'))['states']
    trial=read(job/(k+'.states.json'))['states']
    n=doc['duration']
    need(len(trial)==len(states)==len(plan['frames'])==len(predicted['rows'])==len(manifest['frames'])==
         manifest['reverse']==plan['duration']==n,'incomplete timeline')
    need(doc['fps']==manifest['fps']==plan['fps'],'wrong playback rate')
    if (job/(k+'.fit.json')).exists():
        given=read(job/(k+'.fit.json'))
        need(given['prop']==plan['prop'],'wrong prop')
        for t,(a,b) in enumerate(zip(given['frames'],plan['frames'],strict=True)):
            need(t==a['tick']==b['tick'] and distance(vec(a['before']),FLIP*b['position'])<.001 and
                 distance(vec(a['delta']),FLIP*b['delta'])<.001,('host plan mismatch',t))
    return archive,manifest,plan,predicted,doc,states,trial

def scan(job,k,original,fit):
    job,original,fit=(Path(path).resolve(strict=True) for path in (job,original,fit))
    k=str(k)
    need(k.isascii() and k.isdigit() and job not in (original,fit),'invalid job')
    archive,manifest,plan,predicted,doc,states,trial=metadata(k,job,original,fit)
    diff=job/(k+'.diff.bin')
    delta_sha=sha(diff)
    state_file=job/(k+'.states.json')
    state_sha=sha(state_file)
    out=Path(tempfile.mkdtemp(dir=job,prefix='measure-'))
    env=tool(out)
    cue,=doc['handoffs']
    order=[(h['actor'],h['hand']) for h in states[0]['row']['hands']]
    need(len(order)==len(set(order))==4,'four distinct hands required')
    giver,receiver=[order.index((cue[r],cue[r+'Hand'])) for r in ('giver','receiver')]
    roles={'giver':(giver,4),'receiver':(receiver,4),'hands':tuple(sorted((giver,receiver)))}
    n=doc['duration']
    uncompressed=hashlib.sha256()
    reconstructed=hashlib.sha256()
    max_vertex_error=0.
    changed,rows,intervals=[],[],[]
    binary=archive/(k+'.bin.zst')
    args=[DOTNET/'dotnet.exe',out/'measure.dll',state_file,original/(k+'.digits.bin')]
    with zstd.open(binary,'rb') as raw,diff.open('rb') as patch,subprocess.Popen(
            args,cwd=out,env=env,stdin=subprocess.PIPE,stdout=subprocess.PIPE) as proc:
        try:
            for t,(a,b,item) in enumerate(zip(states,trial,plan['frames'],strict=True)):
                shift=verify_state(a,b,item,t)
                old=Frame(raw,t)
                uncompressed.update(old.raw)
                need(old.sha==a['geometry']==manifest['frames'][t]['geometry'],('original geometry digest',t))
                if any(item['delta']):
                    current=Frame(patch,t)
                    max_vertex_error=max(max_vertex_error,unchanged_hands(old,current,shift,t))
                    changed.append(t)
                else:current=old
                need(current.sha==b['geometry'],('Player geometry digest',t))
                reconstructed.update(current.raw)
                proc.stdin.write(struct.pack('<i',len(current.raw)))
                proc.stdin.write(current.raw)
                proc.stdin.flush()
                result=json.loads(proc.stdout.readline())
                need(result['tick']==t and len(result['closest'])==10 and len(result['hands'])==4,'incomplete scan')
                need(not result['flags'],('collision or unresolved interval',t-1,result['flags'][:2]))
                if t:intervals.append(dict(tick=t-1,checks=result['checks'],flags=0))
                seen={}
                for entry in result['closest']:
                    i,j=entry['a'],entry['b']
                    need(entry['mm']>0,('intersecting or touching faces',t,i,j))
                    if j==4:need(abs(result['hands'][i]['skinMm']-entry['mm'])<1e-6,('digit mismatch',t,i))
                    seen[i,j]=entry
                    if (i,j) in roles.values() or entry['mm']<16:
                        entry['witness']=[current.face(i,entry['i']),current.face(j,entry['j'])]
                need(set(seen)==set(combinations(range(5),2)),'missing pair')
                active=result['hands'][giver]
                skin=active['skinMm']
                pad=active['padMm']
                expected=predicted['rows'][t]
                if expected['skinAfter'] is not None:
                    need(abs(skin-expected['skinAfter'])<.002,('predicted closest surface mismatch',t))
                need(abs(pad-expected['padAfter'])<.002,('predicted pad mismatch',t))
                if item['active']:need(0<skin<=1.5,('holding gap',t,skin))
                row=b['row']
                q=Rotation.from_quat([row['rotation'][axis] for axis in 'xyzw'])
                for name,index,key in [('giver',giver,'give'),('receiver',receiver,'take')]:
                    location=q.apply(vec(row['scale'])*socket(doc,cue,name))+vec(row['position'])
                    measured=distance(vec(b['pads'][index]['point']),location)
                    need(abs(measured-b[key])<.002,('socket mismatch',t,name,measured,b[key]))
                rows.append(dict(tick=t,geometry=current.sha,source=old.sha,position=row['position'],
                    shiftMm=(1000*shift).tolist(),skinMm=skin,padMm=pad,guideMm=b['give'],
                    expectedMm=expected['skinAfter'],receiverMm=seen[roles['receiver']]['mm'],
                    handsMm=seen[roles['hands']]['mm'],minimumMm=min(s['mm']for s in seen.values()),
                    lowestY=result['lowestY'],closest=result['closest'],hands=result['hands']))
            proc.stdin.close()
            need(proc.wait()==0,'surface analysis failed')
            need(not patch.read(1) and not raw.read(1),'trailing mesh data')
        except BaseException:
            proc.kill()
            raise
    need(changed==predicted['changed'] and len(intervals)==n-1,'unexpected modified frames')
    need(uncompressed.hexdigest()==plan['vertices'],'source archive hash')
    need(state_sha==sha(state_file) and delta_sha==sha(diff),'input changed during measurement')
    if (job/'report.json').exists():
        meta=read(job/'report.json')
        if isinstance(meta,list):
            trial_meta,=[r for r in meta if str(r['k'])==k]
            need(trial_meta['diff']==delta_sha and trial_meta['copy']==plan['copy'] and
                 trial_meta['changed']==changed,'host capture disagrees')
    def minimum(name,scope):
        r=min(scope,key=lambda v:v[name])
        return dict(tick=r['tick'],mm=r[name])
    focus=[r for r in rows if plan['frames'][r['tick']]['active']]
    need(focus,'no affected samples')
    report=dict(schema='cine/hold-measure@1',label=k,copy=plan['copy'],out=out.name,states=state_sha,diff=delta_sha,
        plan=sha(fit/(k+'.plan.json')),source=uncompressed.hexdigest(),vertices=reconstructed.hexdigest(),
        fps=doc['fps'],frames=n,order=order,changed=changed,focus=[r['tick'] for r in focus],fourHandsExact=True,
        checkedGroups=n*10,checks=sum(r['checks']for r in intervals),flags=0,model='linear',
        minimum=minimum('minimumMm',rows),giverMinimum=minimum('skinMm',rows),
        receiverMinimum=minimum('receiverMm',rows),handMinimum=minimum('handsMm',rows),
        focusMinimum=minimum('skinMm',focus),focusMaximumMm=max(r['skinMm'] for r in focus),
        maxVertexErrorMm=max_vertex_error,intervals=intervals,rows=rows)
    save(out/(k+'.measure.json'),report)
    return report

if __name__=='__main__':
    cli=argparse.ArgumentParser()
    cli.add_argument('job',type=Path)
    cli.add_argument('original',type=Path)
    cli.add_argument('fit',type=Path)
    cli.add_argument('keys',nargs='*')
    opts=cli.parse_args()
    for k in opts.keys or ['0','1']:
        report=scan(opts.job,k,opts.original,opts.fit)
        summary={key:value for key,value in report.items() if key not in ('rows','intervals')}
        summary['intervals']=len(report['intervals'])
        print(json.dumps(summary,ensure_ascii=False),flush=True)
