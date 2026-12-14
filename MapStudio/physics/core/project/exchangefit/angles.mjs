// The host's actual two-bone solver. Positions are SDK metres on this side.
import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {steer,armSample,target} from '../exchange/solver.mjs'
import {Quaternion,Vector3} from 'three'
const [host,fit,k]=process.argv.slice(2)
const load=async name=>JSON.parse(await readFile(name,'utf8'))
const world=await load(join(host,k+'.world.json'))
const trial=await load(join(fit,k+'.target.json'))
const states=(await load(join(host,k+'.states.json'))).states
const diff=(x,y)=>x.map((v,i)=>v-y[i])
const mm=v=>Math.hypot(...v)*1000
const qa=(a,b)=>Math.acos(Math.min(1,Math.abs(a.reduce((v,x,i)=>v+x*b[i],0))/(Math.hypot(...a)*Math.hypot(...b))))*360/Math.PI
const yaw=new Quaternion().setFromAxisAngle(new Vector3(0,1,0),1.32)
const moved=([x,y,z],offset=true)=>{
  const v=new Vector3(-x,y,z).applyQuaternion(yaw)
  if(offset)v.add(new Vector3(-2,1,1.5))
  return v.toArray()
}
const rota=([x,y,z,w])=>new Quaternion(x,-y,-z,w).premultiply(yaw).toArray()
function mirrored(input,delta,pose,side){
  const other=side==='Right'?'Left':'Right'
  const joints=[['upper','UpperArm'],['lower','Forearm'],['hand','Hand']].map(([key,part])=>{
    const [x,y,z]=moved(input[key].p)
    const [a,b,c,d]=rota(input[key].q)
    return {name:other+part,position:{x:-x,y,z},rotation:{x:a,y:-b,z:-c,w:d}}
  })
  const fresh=steer(armSample({joints},other),moved(delta,false)).pose
  const names=['upper','lower','hand']
  return {mm:Math.max(...names.map(k=>mm(diff(moved(pose[k].p),fresh[k].p)))),
          deg:Math.max(...names.map(k=>qa(rota(pose[k].q),fresh[k].q)))}
}
const actors={}
for(const [role,source] of [['giver',states[0]],['receiver',states.at(-1)]]){
  const id=source.row.owner
  if(actors[id])throw Error('No ownership change')
  actors[id]=role
}
const result={}
for(const [id,role] of Object.entries(actors)){
  const side=process.argv[role==='giver'?5:6]
  const stats=[]
  let old=null
  for(const {tick,actors} of world.frames){
    const base=armSample(actors.find(a=>a.id===id),side)
    const delta=target(trial.frames[tick][role+'Delta'])
    const {pose,degrees,elbowMM}=steer(base,delta)
    const lead=diff(pose.lower.p,base.lower.p)
    const statsAt={tick,degrees,elbowMM,offsetMM:mm(delta),elbow:pose.lower.p,mirror:mirrored(base,delta,pose,side),
      originalElbow:base.lower.p,hand:pose.hand.p,originalHand:base.hand.p}
    if(old){
      statsAt.deltaStepMM=mm(diff(delta,old.delta))
      statsAt.elbowStepMM=mm(diff(lead,old.lead))
      statsAt.wristVelocity=[mm(diff(base.hand.p,old.base.hand.p)),mm(diff(pose.hand.p,old.pose.hand.p))]
      statsAt.armSteps=['upper','lower','hand'].map(b=>[qa(base[b].q,old.base[b].q),qa(pose[b].q,old.pose[b].q)])
    }
    stats.push(statsAt)
    old={pose,base,delta,lead}
  }
  const peak=f=>stats.reduce((m,s)=>f(s)>m.value?{tick:s.tick,value:f(s)}:m,{tick:0,value:0})
  result[role]={id,side,stats,peak:{upper:peak(s=>s.degrees[0]),lower:peak(s=>s.degrees[1]),
    mirrorMM:peak(s=>s.mirror.mm),mirrorDeg:peak(s=>s.mirror.deg),
    offsetMM:peak(s=>s.offsetMM),elbowMM:peak(s=>s.elbowMM),elbowStepMM:peak(s=>s.elbowStepMM),
    deltaStepMM:peak(s=>s.deltaStepMM),wristSpeed:[0,1].map(i=>peak(s=>s.wristVelocity?.[i])),
    armSpeed:[0,1].map(i=>[0,1].map(j=>peak(s=>s.armSteps?.[i][j])))}}
}
process.stdout.write(JSON.stringify(result))
