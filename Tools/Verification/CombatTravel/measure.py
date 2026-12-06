import json,math,itertools
from pathlib import Path
p=Path(__file__).resolve().parent
d=json.loads((p/'量测.json').read_text('utf8'))
fixed,filled,miss,swap=(r['pose'] for r in d['passes'])
src=d['input']
def xz(v):return (v['x'],v['z'])
def minus(x,y):return tuple(a-b for a,b in zip(x,y))
def dist(x,y):return math.dist(x,y)*100
def span(values):return max(dist(i,j) for i in values for j in values)
def path(points):return sum(dist(a,b) for a,b in zip(points,points[1:]))
def uniform(x,y,t):return tuple(a+(b-a)*t for a,b in zip(x,y))
windows=[]
for lo,hi,foot in [(10,11,'L'),(13,15,'L'),(24,26,'R'),(31,32,'R'),(38,44,'L')]:
 frames=range(lo,hi+1)
 columns=[[xz(src[f]['sourceFoot'+foot]) for f in frames]]+[[xz(poses[f]['foot'+foot]) for f in frames] for poses in (fixed,filled)]
 windows.append(dict(start=lo,stop=hi,foot=foot,sourceCM=span(columns[0]),beforeCM=span(columns[1]),filledCM=span(columns[2]),beforeSoleCM=span([xz(fixed[f]["solePatch"]) for f in frames]),filledSoleCM=span([xz(filled[f]["solePatch"]) for f in frames])))
before=json.loads((p/'input/tail.director').read_text('utf8'))['actors'][0]
after=json.loads((p/'input/补出手走位.director').read_text('utf8'))['actors'][0]
sparse={k['frame']:xz(k['position']) for k in after['path']}
keys={}
for a,b in zip(sorted(sparse),sorted(sparse)[1:]):
 for f in range(a,b+1):keys[f]=uniform(sparse[a],sparse[b],(f-a)/(b-a))

orig=xz(before['path'][0]['position'])
source=[xz(r['delta']) for r in src]
pins=[4,9]
staged=[minus(keys[f],orig) for f in range(4,35)]
firstHeading=[minus(source[f],uniform(source[4],source[9],(f-4)/5)) for f in range(4,10)]
def xyz(v):return [v[k] for k in ('x','y','z')]
cut=lambda xs: {k:v for k,v in xs.items() if k not in ('input','passes')}
summary=dict(keyFrames=sorted(sparse),newKeys=len(sparse)-len(before['path']),swapHipCM=dist(xz(swap[4]['hip']),xz(swap[34]['hip'])),edit=cut(d),rawCM=dist(source[4],source[34]),beforePelvisCM=dist(xz(fixed[4]['hip']),xz(fixed[34]['hip'])),
    afterPelvisCM=dist(xz(filled[4]['hip']),xz(filled[34]['hip'])),betweenAnchors=dict(sourceNetCM=dist(source[4],source[9]),
    sourcePathCM=path(source[4:10]),fixedPathCM=0,residualMaximumCM=span(firstHeading),
    newPathCM=path(staged[:6]),maxErrorFromOffChordCM=max(dist(x,y) for x,y in zip(firstHeading,staged[:6]))),
    afterLastAnchor=dict(sourceCM=dist(source[9],source[34]),stageCM=dist(keys[9],keys[34]),
    maxDifferenceCM=max(dist(minus(source[f],source[9]),minus(keys[f],keys[9])) for f in range(9,35))),
    preStartMaxMM=max(10*dist(xz(fixed[f]['hip']),xz(filled[f]['hip'])) for f in range(4)),
    officialTouchChangeMM=math.dist(*[xyz(r['point']) for r in d['passes'][:2]])*1000,windows=windows,
    triangles=json.loads((p/'手部三角相交.json').read_text('utf8')))
print(json.dumps({k:v for k,v in summary.items() if k!='triangles'},ensure_ascii=False,indent=2))
(p/'走位复核.json').write_text(json.dumps(summary,ensure_ascii=False,indent=2),'utf8')
