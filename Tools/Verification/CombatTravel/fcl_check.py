import sys,tempfile,json,struct,hashlib
from pathlib import Path
sys.path.insert(0,str(Path(tempfile.gettempdir())/'DirectorGuardQAlibs313'))
import fcl,numpy as np
p=Path(__file__).resolve().parent;d=json.loads((p/'量测.json').read_text('utf8'));out={}
for case in d['passes']:
 name=case['label'];rows=[]
 with (p/(name+'.dat')).open('rb')as data:
  def i32():return struct.unpack('<i',data.read(4))[0]
  def info():
   a=[]
   for _ in range(i32()):
    n=i32();k=i32();tri=np.frombuffer(data.read(4*k),'<i4').reshape(-1,3);a.append((n,tri))
   return a
  sides=[info(),info()]
  for f in range(7,11):
   meshes=[]
   for patches in sides:
    vs=[];ts=[];start=0
    for n,tri in patches:
     vs.append(np.frombuffer(data.read(12*n),'<f4').reshape(-1,3));ts.append(tri+start);start+=n
    v=np.ascontiguousarray(np.concatenate(vs),'d');t=np.ascontiguousarray(np.concatenate(ts),'i4')
    m=fcl.BVHModel();m.beginModel(len(t),len(v));m.addSubModel(v,t);m.endModel();meshes.append(fcl.CollisionObject(m))
   hit=fcl.CollisionResult()
   if fcl.collide(*meshes,fcl.CollisionRequest(num_max_contacts=1,enable_contact=True),hit):
    h=hit.contacts[0];params=dict(leftTriangle=h.b1,rightTriangle=h.b2,pointM=list(h.pos),distanceCM=0)
   else:
    dist=fcl.DistanceResult();cm=100*fcl.distance(*meshes,fcl.DistanceRequest(enable_nearest_points=True),dist)
    params=dict(leftTriangle=dist.b1,rightTriangle=dist.b2,distanceCM=round(cm,4))
   rows.append({'frame':f,**params})
 assert data.closed
 out[name]=rows
 print(name,case['kind'],case['hit'],case['point'],[row['distanceCM'] for row in rows],flush=True)
(p/'手部三角相交.json').write_text(json.dumps(out,ensure_ascii=False,indent=2),'utf8')
