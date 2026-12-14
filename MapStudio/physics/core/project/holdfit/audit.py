"""Rebuild translated vertices in memory and scan the ten collision pairs.

The original Player is never launched. The collision program consumes one
little-endian triangle frame at a time and never writes an expanded stream.
"""
from pathlib import Path
import sys,os,subprocess,io,struct,zipfile,json
from scipy.spatial.transform import Rotation
HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent/'releaseaudit'))
from extract import read_frame,load,save,digest,hashlib,zstd,np,narrow,gap,need,Mesh
from between import check

DOTNET=Path(os.environ['ProgramFiles'])/'dotnet'
def build(out):
    os.environ.update(DOTNET_CLI_HOME=str(out),DOTNET_CLI_TELEMETRY_OPTOUT='1',DOTNET_PROCESSOR_COUNT='1',
                      TEMP=str(out),TMP=str(out),DOTNET_SKIP_FIRST_TIME_EXPERIENCE='1')
    def latest(folder):
        return max((p for p in folder.glob('10.*') if '-' not in p.name),key=lambda p:tuple(map(int,p.name.split('.'))))
    sdk=latest(DOTNET/'sdk')
    runtime=latest(DOTNET/'shared/Microsoft.NETCore.App')
    refs=[f'-r:"{f}"'for f in sorted(runtime.glob('*.dll'))if f.name.startswith(('System.','mscorlib.','netstandard.')) and 'Native' not in f.name]
    with (out/'refs.rsp').open('x',encoding='utf8') as f:f.write('\n'.join(refs))
    subprocess.run([DOTNET/'dotnet.exe',sdk/'Roslyn/bincore/csc.dll','-noconfig','-nologo','-nostdlib+','-parallel-',
        '-optimize+','-main:SweepStream','-out:check.dll','@refs.rsp',HERE.parent/'sweep/Linear.cs',HERE/'SweepStream.cs'],cwd=out,check=True)
    save(out/'check.runtimeconfig.json',dict(runtimeOptions=dict(tfm='net10.0',framework=dict(name='Microsoft.NETCore.App',version=runtime.name))))

class Buffer:
    def __init__(self,stream):
        self.stream=stream
        self.bytes=bytearray()
    def read(self,n):
        raw=self.stream.read(n)
        self.bytes.extend(raw)
        return raw

def translated(buffer,offset):
    cursor=4
    def integer():
        nonlocal cursor
        x=struct.unpack_from('<i',buffer,cursor)[0]
        cursor+=4
        return x
    for i in range(5):
        for _ in range(integer()):
            length=integer()
            cursor+=length
            count=integer()
            if i==4:
                xyz=np.frombuffer(buffer,dtype='<f4',count=count*9,offset=cursor).reshape(-1,3)
                xyz[:]=(xyz.astype('f8')+offset).astype('<f4')
            cursor+=36*count
    need(cursor==len(buffer),'triangle layout')

def vector(q):return np.array([q[k] for k in 'xyz'],dtype='f8')
def surface_distance(point,mesh):
    sample=np.broadcast_to(point,mesh.tri.shape)
    return float(1000*np.sqrt(narrow(sample,mesh.tri)[0].min()))

def point_for(doc,source):
    cue,=doc['handoffs']
    prop,=[p for p in doc['props'] if p['id']==cue['prop']]
    name=cue[source+'PalmSocket']
    for socket in prop['sockets']:
        if name and socket['id']==name:return vector(socket['position'])
    return vector(cue['gripLocal' if source=='giver' or not cue['separateGrips'] else 'receiverGripLocal'])

def delta(row,item):
    # Round exactly once when passing the world translation to a float host.
    position=vector(row['position'])
    wanted=np.array(item['delta'])*[-1,1,1]
    changed=(position.astype('<f4')+wanted.astype('<f4')).astype('f8')
    return changed-position

def run(out,k):
    root=out.parents[1]
    original=load(root/'releaseaudit/review-GEXRmn'/(k+'.retreat.evidence.json'))
    planfile=out/(k+'.plan.json')
    plan=load(planfile)
    archive=root/original['source']
    source=archive.parent
    need(source.resolve().is_relative_to(root/'retreat'),'archive')
    pack=source/(k+'.directorpack')
    states=source/(k+'.states.json')
    need(digest(pack.read_bytes())==plan['copy']==original['copy'],'copy')
    need(digest(states.read_bytes())==plan['states']==original['states'],'state')
    with zipfile.ZipFile(pack) as z:doc=json.loads(z.read('project.director'))
    grip=point_for(doc,'giver')
    pose=load(states)['states']
    n=doc['duration']
    need(n==plan['duration']==len(pose)==len(original['rows'])==len(plan['frames']),'duration')
    before,after=hashlib.sha256(),hashlib.sha256()
    pairs=original['rolePairs']
    hand=pairs['giver'][0]
    rows,intervals=[],[]
    changed=[]
    last=None
    with zstd.open(archive,'rb') as stream,subprocess.Popen(
            [DOTNET/'dotnet.exe',out/'check.dll',str(n)],cwd=out,stdin=subprocess.PIPE,stdout=subprocess.PIPE) as proc:
        try:
            for t,(sample,state) in enumerate(zip(plan['frames'],pose,strict=True)):
                row=state['row']
                need(t==sample['tick']==row['tick'],'tick')
                reader=Buffer(stream)
                meshes,original_geometry=read_frame(reader,t,before)
                source_frame=original['rows'][t]
                need(source_frame['geometry']==original_geometry,'original geometry')
                offset=delta(row,sample)
                if np.any(offset):
                    translated(reader.bytes,offset)
                    actual,geometry=read_frame(io.BytesIO(reader.bytes),t,after)
                    for i in range(4):need(np.array_equal(meshes[i].tri,actual[i].tri),'actor moved')
                    need(np.max(np.abs(actual[4].tri-meshes[4].tri-offset))<1e-6,'rounding')
                    meshes=actual
                    changed.append(t)
                else:
                    geometry=original_geometry
                    after.update(reader.bytes)
                proc.stdin.write(struct.pack('<i',len(reader.bytes)))
                proc.stdin.write(reader.bytes)
                proc.stdin.flush()
                if t:
                    sweep=json.loads(proc.stdout.readline())
                    need(sweep['tick']==t-1,'sweep tick')
                    sweeps=dict(tick=t-1,checks=sweep['checks'],flags=len(sweep['rows']),examples=sweep['rows'][:3])
                values={}
                for name,(a,b) in pairs.items():
                    m=gap(meshes[a],meshes[b])
                    values[name]=m
                position=vector(row['position'])
                rot=Rotation.from_quat([row['rotation'][v] for v in 'xyzw'])
                socket=position+rot.apply(vector(row['scale'])*grip)
                pad=vector(state['pads'][hand]['point'])
                need(abs(np.linalg.norm(pad-socket)*1000-state['give'])<.002,'socket')
                pad_after=surface_distance(pad,meshes[-1])
                guide_after=float(1000*np.linalg.norm(pad-socket-offset))
                old=source_frame['distances']['giver']
                if 'mm'in old:
                    expected=old['mm']-np.linalg.norm(offset)*1000
                    need(values['giver']['mm']>=expected-.002,'minimum distance')
                    if sample['active']:need(values['giver']['mm']<=plan['targetMm']+.002,'gap recheck')
                if not np.any(offset):need(abs(pad_after-old['padMm'])<.002,'pad')
                result=dict(tick=t,geometry=geometry,position=(position*[-1,1,1]).tolist(),
                            candidate=((position+offset)*[-1,1,1]).tolist(),delta=(offset*[-1,1,1]).tolist(),
                            nativeRotation=row['rotation'],nativeScale=row['scale'],distances=values,
                            skinBefore=old.get('mm'),skinAfter=values['giver'].get('mm'),padBefore=old['padMm'],
                            padAfter=pad_after,guideBefore=state['give'],guideAfter=guide_after)
                if t and (np.any(offset) or np.any(rows[-1]['delta'])):
                    tests={}
                    for role in ['giver','receiver','hands']:
                        a,b=pairs[role]
                        tests[role]=check(last[a],last[b],meshes[a],meshes[b],
                            rows[-1]['distances'][role],values[role])
                    sweeps['thresholds']=tests
                if t:intervals.append(sweeps)
                last=meshes
                rows.append(result)
            need(not stream.read(1),'trailing frames')
            proc.stdin.close()
            need(proc.wait()==0,'sweep failed')
        except BaseException:
            proc.kill()
            raise
    need(before.hexdigest()==plan['vertices']==original['vertices'],'vertices')
    report=dict(schema='cine/hold-scan@1',plan=digest(planfile.read_bytes()),copy=plan['copy'],states=plan['states'],
        original=before.hexdigest(),candidate=after.hexdigest(),changed=changed,rows=rows,intervals=intervals,
        orientation='fixed',motion='translation',model='linear',previewOnly=True)
    save(out/(k+'.scan.json'),report)
    print(k,changed,'flags',sum(r['flags']for r in intervals),'pairs',
          sum(m['pairs']for r in rows for m in r['distances'].values()),flush=True)

if __name__=='__main__':
    out=Path(sys.argv[1]).resolve()
    need(out.parent.name=='holdfit' and out.name.startswith('check-'),'output')
    build(out)
    for k in ['0','1']:run(out,k)
