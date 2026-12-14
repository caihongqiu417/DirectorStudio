import {add,dist,rotate} from '../../../actors/math.mjs'
import {segmentGap} from '../recheck/fit/gap.mjs'
import {projectFloor} from '../recheck/fit/case.mjs'

const mm=x=>1000*x
const gap=(a,b,r,s,box)=>Math.max(0,-mm(segmentGap(a,b,r,s,box)))
const world=(p,v)=>add(p.position,rotate(p.rotation,v))
const horizontal=(a,b)=>mm(Math.hypot(a[0]-b[0],a[2]-b[2]))
const includes=(c,id)=>c.a===id||c.b===id

export function measure(take,{id,boxId},open,progress){
  const {bedId,supports}=take.metadata.grade
  const rig=take.systems.actors.tracks[id].rig
  const specs=take.systems.rigid.proxies.filter(p=>p.actor===id)
  const ids=new Set(specs.map(p=>p.id)),ground=new Set(take.systems.scene.scene.bodies.filter(b=>b.collision==='floor').map(b=>b.id))
  const sample=projectFloor(take),contacts=new Set(),feet=[]
  const stats={shin:0,sole:0,pad:0,shaft:0,footBelow:0,support:0,heelDrift:0,toeDrift:0,heelError:0,
    hits:0,gate:0,cloth:0,wet:0,boxWet:0,wave:0,boxLowest:Infinity,stanceError:0}
  const height=(point,radius)=>{
    const hit=sample(point)
    if(!hit.valid||hit.body!==bedId||hit.unit!=='m')throw Error('脚下缺少可核实的地形')
    return mm(point[1]-radius-hit.point[1])
  }
  const tl=open(take)
  let first
  try{
    for(let t=0;t<tl.length;t++){
      if(!(t%24))progress(t)
      const f=tl.at(t),j=f.actors.find(a=>a.id===id).joints
      const {rigid,cloth,environment}=f.channels
      const box=f.bodies.find(b=>b.id===boxId)?.proxies?.[0]
      if(box?.kind!=='box')throw Error('需要单独求解的箱体')
      // A visible proxy may lack a rigid collider. Include its enclosing box,
      // even for cylinders, so the walk cannot pass through a nearby tree.
      for(const body of f.bodies){
        if(ground.has(body.id)||body.id===boxId)continue
        for(const proxy of body.proxies){
          if(!proxy.size)throw Error('存在无法核验的障碍形状')
          const radius=Math.hypot(...proxy.size)*.5
          for(const part of specs){
            const a=j[part.joint],b=part.end?j[part.end]:part.joint.endsWith('Foot')?j[part.joint.replace(/Foot$/,'Toes')]:a
            const r=part.radius,s=part.joint.endsWith('Foot')?rig.toe:r
            if(dist(a,proxy.position)>radius+dist(a,b)+Math.max(r,s))continue
            if(gap(a,b,r,s,proxy)>.01)contacts.add(JSON.stringify(['obstacle',body.id,part.joint]))
          }
        }
      }
      first??=box.position.slice()
      stats.travel=horizontal(first,box.position)
      stats.boxLowest=Math.min(stats.boxLowest,box.position[1])
      const row={}
      for(const side of ['Left','Right']){
        const spec=part=>specs.find(p=>p.joint===side+part)
        const shin=spec('Shin'),foot=spec('Foot'),r=shin.radius
        const [k,a,b]=['Shin','Foot','Toes'].map(key=>j[side+key])
        const p=rigid.proxies.find(v=>v.id===foot.id),q=rigid.proxies.find(v=>v.id===shin.id)
        const half=dist(k,a)/2
        const depth=gap(k,a,r,r,box)
        if(depth>stats.shin)Object.assign(stats,{shin:depth,side,tick:t})
        stats.sole=Math.max(stats.sole,gap(a,b,rig.heel,rig.toe,box))
        stats.shaft=Math.max(stats.shaft,gap(world(q,[0,-half,0]),world(q,[0,2*(shin.halfHeight??half)-half,0]),r,r,box))
        stats.heelError=Math.max(stats.heelError,mm(p.error))
        for(const s of foot.shapes){
          const center=world(p,s.offset)
          stats.pad=Math.max(stats.pad,gap(center,center,s.radius,s.radius,box))
          stats.footBelow=Math.max(stats.footBelow,-height(center,s.radius))
        }
        if(supports.some(w=>side===w.side&&t>=w.start&&t<=w.end)){
          stats.stanceError=Math.max(stats.stanceError,mm(p.error))
          stats.support=Math.max(stats.support,Math.abs(height(a,rig.heel)),Math.abs(height(b,rig.toe)))
        }
        row[side]=[p.position,world(p,foot.shapes.at(-1).offset)]
      }
      feet.push(row)
      let hit=false,gate=false
      for(const c of rigid.contacts){
        if(c.impulse<=1e-7||ground.has(c.a)||ground.has(c.b))continue
        const actor=ids.has(c.a)||ids.has(c.b)
        if(actor&&includes(c,boxId)){hit=true;continue}
        if(actor&&rigid.joints?.some(j=>j.type==='hinge'&&includes(c,j.child)))gate=true
        if(actor||includes(c,boxId))contacts.add(JSON.stringify([c.a,c.b].sort()))
      }
      stats.hits+=+hit
      stats.gate+=+gate
      const strips=cloth?.items?.filter(s=>s.metrics.hits.length)??[]
      stats.cloth+=+(strips.length>0)
      for(const s of strips)contacts.add(JSON.stringify(['cloth',s.id]))
      const water=environment?.contacts?.filter(c=>c.kind==='water')??[]
      stats.wet+=+water.some(c=>c.actor===id)
      stats.boxWet+=+water.some(c=>c.body===boxId)
      stats.wave=Math.max(stats.wave,...(environment?.surfaces??[]).filter(s=>s.kind==='water').map(s=>mm(s.peak)))
    }
  }finally{tl.dispose()}
  for(const {start,end,side} of supports)for(let t=start;t<=end;t++){
    const a=feet[start][side],b=feet[t][side]
    stats.heelDrift=Math.max(stats.heelDrift,horizontal(a[0],b[0]))
    stats.toeDrift=Math.max(stats.toeDrift,horizontal(a[1],b[1]))
  }
  if(Object.values(stats).some(n=>typeof n==='number'&&!Number.isFinite(n)))throw Error('无法测量完整走位')
  return {...stats,contacts:[...contacts].sort()}
}
