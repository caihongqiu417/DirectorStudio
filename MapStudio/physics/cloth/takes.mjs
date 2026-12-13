// 可序列化的空工程和两次独立排练。仅样本代码含走位与角色名。
import { add, sub, norm, mul, mix, dot } from './contact.mjs'

export function blank() { return {fps:30,shots:[]} }
export function populate(project) {
  return {...project,shots:[
    {type:'panel',frames:162,sweep:0.24,damping:2.6},
    {type:'line',frames:162,reach:0.812,sag:0.52}
  ]}
}

export function preview(project,edit) {
  const proposed=structuredClone(project)
  const {shot,key,value}=edit
  if (!Number.isFinite(value) || !Object.hasOwn(proposed.shots[shot],key) ||
      typeof proposed.shots[shot][key]!=='number') throw new Error('invalid numeric edit')
  proposed.shots[shot][key]=value
  return proposed
}

const smooth=t=>t*t*(3-2*t)
function keys(t,points) {
  for (let i=1;i<points.length;i++) {
    const [a,l]=points[i-1], [b,r]=points[i]
    if (t<=b) return mix(l,r,smooth(Math.max(0,(t-a)/(b-a))))
  }
  return points.at(-1)[1]
}
const unit=v=>mul(v,1/norm(v))
function elbow(a,b,out) {
  const d=sub(b,a), u=unit(d)
  const normal=unit(sub(out,mul(u,dot(u,out))))
  return add(mix(a,b,0.5),mul(normal,Math.sqrt(Math.max(0,0.34**2-dot(d,d)/4))))
}
function figure(id,x,z,front,lean,arm,goal) {
  const P=(dx,y,dz)=>[x-front*dx,y,z+front*dz]
  const j={Pelvis:P(0,0.93,lean*0.4),Chest:P(0,1.32,lean),
    Neck:P(0,1.48,lean),Head:P(0,1.63,lean)}
  for (const sign of [-1,1]) {
    const s=sign===1?'Right':'Left'
    j[s+'Thigh']=P(sign*0.104,0.92,lean*0.4)
    j[s+'Shin']=P(sign*0.133,0.5,0.05+sign*0.07)
    j[s+'Foot']=P(sign*0.15,0.08,sign*0.09)
    j[s+'Toes']=P(sign*0.15,0.063,sign*0.09+0.137)
    const shoulder=j[s+'UpperArm']=P(sign*0.19,1.39,lean)
    const hand=j[s+'Hand']=s===arm ? goal : P(sign*0.277,0.75,lean+0.093)
    j[s+'Forearm']=elbow(shoulder,hand,[-front*sign*0.4,-1,-0.48*front])
  }
  return {id,joints:j}
}
export function actorShapes(actor) {
  const bones=[['Head','Head',0.119],['Neck','Chest',0.102],['Chest','Pelvis',0.165]]
  for (const s of ['Left','Right']) {
    for (const [a,b,r] of [['UpperArm','Forearm',0.058],['Forearm','Hand',0.049],['Hand','Hand',0.064],
      ['Thigh','Shin',0.083],['Shin','Foot',0.066],['Foot','Toes',0.061]]) bones.push([s+a,s+b,r])
  }
  return bones.map(([jointA,jointB,radius])=>({actor,jointA,jointB,radius,id:actor+'/'+jointA}))
}

function grid(id,cols,rows,sample,pin) {
  const vertices=[],pins=[],triangles=[], stride=cols+1
  for (let j=0;j<=rows;j++) for (let i=0;i<=cols;i++) {
    const k=vertices.length
    vertices.push(sample(i/cols,j/rows))
    if (!j) pins.push({index:k,...pin(i/cols)})
    if (j && i) {
      const a=k-stride-1,b=k-stride,c=k-1
      if ((i+j)%2) triangles.push([a,b,k],[a,k,c])
      else triangles.push([a,b,c],[c,b,k])
    }
  }
  return {kind:'cloth',id,vertices,pins,triangles}
}

export function sample(shot,tick,fps=30) {
  const time=tick/fps, f=time*30
  let actors, bodies=[]
  if (shot.type==='panel') {
    const [lean]=keys(f,[[0,[0]],[12,[0]],[41,[0.124]],[64,[0.09]],[98,[0]]])
    const hand=keys(f,[[0,[-0.093,0.75,0.345]],[8,[-0.093,0.75,0.345]],
      [30,[-0.17,1.14,0.103]],[42,[-0.129,1.22,-0.099]],
      [62,[shot.sweep,1.2,-0.045]],[72,[shot.sweep,1.18,0.043]],
      [87,[-0.092,1.02,0.213]],[106,[-0.093,0.75,0.345]]])
    actors=[figure('a',-0.37,0.438,-1,lean,'Right',hand),figure('b',0.53,-0.53,1,0)]
  } else {
    const [dist,z,y]=keys(f,[[0,[0.67,0.203,1.02]],[15,[0.67,0.203,1.02]],
      [48,[0.759,-0.084,1.13]],[70,[shot.reach,-0.208,1.17]],
      [88,[shot.reach,-0.208,1.17]],[129,[0.67,0.203,1.02]]])
    actors=[figure('a',-1.127,-0.19,1,0,'Left',[-dist,y,z]),
      figure('b',1.127,-0.19,1,0,'Right',[dist,y,z])]
    bodies=[{id:'post',position:[0,0,0],rotation:[0,0,0,1]}]
  }
  return {tick,time,dt:1/fps,actors,bodies,events:[]}
}

export function settings(shot) {
  if (shot.type==='panel') {
    const curtain=grid('panel',9,18,(u,v)=>[-0.03+0.945*u,2.02-1.89*v,0],()=>({}))
    const cape=grid('cape',6,9,(u,v)=>[-0.37+0.38*(u-0.5),1.39-0.81*v,0.625],
      blend=>({actor:'a',joint:'LeftUpperArm',jointB:'RightUpperArm',blend,offset:[0,0,0.187]}))
    return {hz:480,iterations:6,items:[{...curtain,damping:shot.damping},{...cape,damping:2.5}],groundY:0,
      colliders:[...actorShapes('a'),...actorShapes('b')]}
  }
  const vertices=Array.from({length:25},(_,i)=>{
    const u=i/12-1
    return [0.67*u,1.02-shot.sag*(1-u*u),0.203]
  })
  return {hz:480,iterations:16,groundY:0,items:[{kind:'rope',id:'cord',vertices,damping:2.8,radius:0.016,
    pins:[{index:0,actor:'a',joint:'LeftHand'},{index:24,actor:'b',joint:'RightHand'}]}],
    colliders:[{id:'post',body:'post',radius:0.142,a:[0,0,0],b:[0,1.47,0]}]}
}
