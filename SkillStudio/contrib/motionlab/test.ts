import assert from 'node:assert/strict'
import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {homedir} from 'node:os'
import * as T from 'three'
import {loadPerformer,performers,type PerformerId} from './index'
const out=join(homedir(),'Documents','SkillStudioDev','contrib','motionlab')
mkdirSync(out,{recursive:true})
const log=[],summary=[]
for(const id of Object.keys(performers) as PerformerId[]){
 const a=await loadPerformer(id)
 for(const action of ['gather','sweep','leap','move'] as const){
 let previous:T.Quaternion[]|undefined,maxWrist=0,minSole=Infinity,maxAir=0,maxDrift=0
 const pins=new Map<string,T.Vector3>()
 let worstSupport=0,peakFrame=0,peakVelocity=0,handGap=0,lastHand:T.Vector3|undefined
 let origin:T.Vector3|undefined
 for(let f=0;f<=48;f++){
 const p={action,time:f/30,release:22/30,duration:48/30,hand:action==='gather'?'center' as const:'right' as const,power:1}
 a.root.position.x=action==='move'?.38*T.MathUtils.smoothstep(f,8,30):0
 a.sample(p)
 const joint=(s:string)=>a.root.getObjectByName(s)!
 const shoes=['left','right'].map(side=>{
 const m=joint('shoe-'+side) as T.Mesh
 const verts=m.geometry.getAttribute('position')
 let y=Infinity
 for(let i=0;i<verts.count;i++)y=Math.min(y,m.localToWorld(new T.Vector3().fromBufferAttribute(verts,i)).y)
 return y})
 const wrist=['left','right'].flatMap(s=>[joint('wrist-'+s).getWorldQuaternion(new T.Quaternion()),joint('wrist-'+s).quaternion.clone()])
 const angles=wrist.map((q,i)=>previous?T.MathUtils.radToDeg(q.angleTo(previous[i])):0);previous=wrist
 const hip=joint('pelvis').getWorldPosition(new T.Vector3())
 const foot=joint('ankle-left').getWorldPosition(new T.Vector3())
 if(!origin)origin=foot.clone()
 if(action==="move" && f===20)origin=foot.clone()
 if((action!=="move" || f<=3 || f>=20) && (action!=='leap'||f<14))maxDrift=Math.max(maxDrift,Math.hypot(foot.x-origin.x,foot.z-origin.z))
 minSole=Math.min(minSole,...shoes);maxAir=Math.max(maxAir,Math.min(...shoes));maxWrist=Math.max(maxWrist,...angles)
  const right=a.point('right')
 const handSpeed=lastHand?right.distanceTo(lastHand)*30:0
 if(handSpeed>peakVelocity){peakVelocity=handSpeed;peakFrame=f}lastHand=right.clone()
 const handMesh=joint('wrist-right').children.find(x=>x instanceof T.Mesh) as T.Mesh
 const vertices=handMesh.geometry.getAttribute('position'),idx=handMesh.geometry.index!
 const crown=joint('right').localToWorld(new T.Vector3(0,0,.006))
 let gap=Infinity
 for(let j=0;j<idx.count;j+=3){
   const vertex=(k:number)=>handMesh.localToWorld(new T.Vector3().fromBufferAttribute(vertices,idx.getX(j+k)))
   const tri=new T.Triangle(vertex(0),vertex(1),vertex(2))
   gap=Math.min(gap,tri.closestPointToPoint(crown,new T.Vector3()).distanceTo(crown))
 }
 handGap=Math.max(handGap,gap)
 for(const side of ['left','right']){
   const planted=action==='move'?(side==='left'?(f<=3||f>=20):(f<=21||f>=39)):side==='left'?(action!=='leap'||f<=10||f>=35):(f===0||f>=18&&f<=34||f===48)&&(action!=='leap'||f>=35)
   const world=joint('ankle-'+side).getWorldPosition(new T.Vector3())
   if(!planted){pins.delete(side);continue}
   if(!pins.has(side))pins.set(side,world.clone())
   const pin=pins.get(side)!
   worstSupport=Math.max(worstSupport,Math.hypot(world.x-pin.x,world.z-pin.z))
 }a.sample({...p,time:.113});a.sample(p);assert(right.distanceTo(a.point('right'))<1e-9)
 assert(angles.every(Number.isFinite))
 log.push({id,action,f,hip:hip.toArray(),leftSole:shoes[0],rightSole:shoes[1],leftAnkle:foot.toArray(),angles})
 }
 assert(worstSupport<.001,"承重脚水平漂移超过 1 毫米")
 assert(minSole>-.001 && maxWrist<35,"鞋底或腕转超出样例范围")
 if(action==="leap")assert(maxAir>.35 && maxAir<.43)
 summary.push({id,action,minSole,maxAir,maxDrift,maxWrist,worstSupport,peakFrame,peakVelocity,handGap})
 }
 a.dispose()
}
const tag=process.argv[2]??'after'
writeFileSync(join(out,tag+'-frames.json'),JSON.stringify(log));writeFileSync(join(out,tag+'-summary.json'),JSON.stringify(summary,null,2));console.table(summary)
