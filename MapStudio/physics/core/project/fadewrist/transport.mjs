import {Quaternion,Vector3} from 'three'
import {readPack,copyArchive,bytesOf,sha} from '../pack.mjs'
import {rehearse,readExchange} from '../exchange/index.mjs'
import {armSample} from '../exchange/solver.mjs'

const need=(x,msg)=>{if(!x)throw Error(msg)}
const vec=p=>new Vector3(...p)
const arr=p=>[p.x,p.y,p.z]
const rot=q=>new Quaternion(...q).normalize()
const point=([x,y,z])=>({x,y,z})
const quat=([x,y,z,w])=>({x,y,z,w})
const decode=bytes=>JSON.parse(new TextDecoder('utf8',{fatal:true}).decode(bytes))
const dist=(a,b)=>vec(a).distanceTo(vec(b))
function unit(v){
  need(v.length()>1e-7,'姿态退化')
  return v.normalize()
}
function swing(a,b){
  need(unit(a).dot(unit(b))>-1+1e-8,'反向共线')
  return new Quaternion().setFromUnitVectors(a,b)
}
function reference(arm,axis){
  const ray=unit(vec(arm.hand.p).sub(vec(arm.upper.p)))
  const radial=unit(vec(arm.lower.p).sub(vec(arm.upper.p)).projectOnPlane(ray))
  return radial.applyQuaternion(swing(ray,axis.clone()))
}

// SDK right-handed world coordinates. Endpoints are the unmodified poses.
// Use the real local bone axes, which need not be principal x/y/z axes.
export function bridge(start,end,arm,goal,t){
  need(t>0&&t<1,'只修改区间内部')
  const a=vec(arm.upper.p),b=vec(arm.lower.p),c=vec(arm.hand.p),d=vec(goal)
  const r=a.distanceTo(b),s=c.distanceTo(b),l=a.distanceTo(d)
  need(l>=Math.abs(r-s)&&l<=r+s&&Math.min(r,s,l)>1e-6,'目标超出原有臂展')
  const axis=unit(d.clone().sub(a))
  const n=reference(start,axis),m=reference(end,axis)
  const theta=Math.atan2(axis.dot(n.clone().cross(m)),n.dot(m))
  need(Math.abs(theta)<Math.PI-1e-5,'两端肘平面反向')
  const u=t*t*(3-2*t)
  const x=(r*r-s*s+l*l)/(2*l)
  const e=a.clone().addScaledVector(axis,x).addScaledVector(n.applyAxisAngle(axis,u*theta),
    Math.sqrt(Math.max(0,r*r-x*x)))
  function orient(part,from,to){
    const first=rot(start[part].q),last=rot(end[part].q)
    need(Math.abs(first.dot(last))>1e-6,'两端旋转方向不唯一')
    const blended=first.slerp(last,u)
    const local=from.applyQuaternion(rot(arm[part].q).invert())
    const delta=swing(local.applyQuaternion(blended),to)
    return blended.premultiply(delta).normalize().toArray()
  }
  const upper=orient('upper',b.clone().sub(a),e.clone().sub(a))
  const lower=orient('lower',c.clone().sub(b),d.clone().sub(e))
  const next={upper:{p:arm.upper.p.slice(),q:upper},lower:{p:e.toArray(),q:lower},hand:{p:goal.slice(),q:arm.hand.q.slice()}}
  function fk(part,from){
    return from.applyQuaternion(rot(arm[part].q).invert()).applyQuaternion(rot(next[part].q))
  }
  const elbow=a.clone().add(fk('upper',b.clone().sub(a)))
  const wrist=elbow.clone().add(fk('lower',c.clone().sub(b)))
  const fkMm=1000*Math.max(elbow.distanceTo(e),wrist.distanceTo(d))
  need(fkMm<.01,'关节复算未到达目标')
  return {next,fkMm}
}

export async function stableRehearsal(source,receipt,files){
  const input=Uint8Array.from(source)
  const group=Object.fromEntries(['world','states','target'].map(k=>[k,Uint8Array.from(files[k])]))
  const plan=decode(group.target)
  const {track}=await rehearse(input,receipt,group)
  const {link:cue}=track
  need(plan.method==='endpoints@1'&&plan.world===track.world&&plan.states===track.states,'方案与实采来源不符')
  const world=decode(group.world)
  const results=[]
  for(const [role,part] of [['giver','give'],['receiver','take']]){
    const [lo,hi]=plan.windows[role]
    need(Number.isInteger(lo)&&Number.isInteger(hi)&&0<=lo&&lo+1<hi&&hi<track.duration&&
      (role==='giver'?lo===cue.frame:hi===cue.frame),'参考时段不符')
    const sample=t=>{
      const found=world.frames[t].actors.filter(a=>a.id===cue[role])
      need(found.length===1,'缺少唯一演员')
      return armSample(found[0],cue[role+'Hand'])
    }
    const first=sample(lo),last=sample(hi)
    const active=track.keys.filter(k=>k[part].active)
    need(active.length===hi-lo-1&&active.every((k,i)=>k.tick===lo+1+i),'只对连续空手时段求解')
    for(const key of active){
      const patch=key[part],base=sample(key.tick)
      const {next,fkMm}=bridge(first,last,base,arr(patch.nextC),(key.tick-lo)/(hi-lo))
      patch.nextB=point(next.lower.p)
      patch.nextAq=quat(next.upper.q)
      patch.nextBq=quat(next.lower.q)
      patch.elbowMM=1000*dist(base.lower.p,next.lower.p)
      patch.angle=Math.max(...['upper','lower'].map(p=>rot(base[p].q).angleTo(rot(next[p].q))))*180/Math.PI
      results.push({tick:key.tick,role,fkMm})
    }
  }
  const pack=await readPack(input)
  const encoded=bytesOf(track),token=await sha(encoded)
  need(encoded.length<1048507,'轨道过长')
  pack.doc.handoffs[0].holdTrack='EX1.'+token+'.'+new TextDecoder().decode(encoded)
  const bytes=await copyArchive(pack,pack.doc)
  const reopened=await readPack(bytes)
  need(JSON.stringify(await readExchange(reopened.doc))===JSON.stringify(track),'重开后轨道不一致')
  return {bytes,signature:reopened.signature,track,token,results}
}
