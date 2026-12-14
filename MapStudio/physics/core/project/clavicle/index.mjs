import {Vector3,Quaternion} from 'three'
import {steer} from '../exchange/solver.mjs'

const need=(v,s)=>{if(!v)throw Error(s)}
const rad=Math.PI/180
const q=a=>new Quaternion(...a).normalize()
const p=j=>new Vector3(...j.p)
const minus=(a,b)=>p(a).sub(p(b))
const mm=(a,b)=>minus(a,b).length()*1000
const relative=(a,b)=>q(a.q).invert().multiply(q(b.q))
const angle=(a,b)=>a.angleTo(b)/rad
const valid=(a,n)=>Array.isArray(a)&&a.length===n&&a.every(Number.isFinite)
function check(chain){
  for(const j of ['collar','upper','lower','hand']){
    const bone=chain?.[j]
    need(valid(bone?.p,3)&&valid(bone.q,4)&&Math.abs(Math.hypot(...bone.q)-1)<.0001,'肩带与手臂骨骼不完整')
  }
  const {collar,upper,lower,hand}=chain
  need(Math.min(mm(collar,upper),mm(upper,lower),mm(lower,hand),mm(upper,hand))>.01,'骨长无法判定')
}

// Swing the clavicle in its current plane with the wrist. Positive arc
// moves the upper arm origin towards the wrist. The wrist stays in world space.
export function swing(chain,degrees){
  check(chain)
  need(Number.isFinite(degrees)&&Math.abs(degrees)<90,'无效的锁骨角')
  if(!degrees)return structuredClone(chain)
  const {collar,upper,hand}=chain
  const direction=minus(upper,collar),axis=direction.clone().cross(minus(hand,collar))
  if(axis.length()<1e-8)return null
  const delta=new Quaternion().setFromAxisAngle(axis.normalize(),degrees*rad)
  const move=direction.clone().applyQuaternion(delta).sub(direction)
  const target=p(hand).sub(move)
  const reach=p(upper).distanceTo(target)
  const a=mm(upper,chain.lower)/1000,b=mm(chain.lower,hand)/1000
  if(reach<=Math.abs(a-b)+1e-7||reach>=a+b-1e-7)return null
  if(minus(chain.lower,upper).cross(minus(hand,upper)).length()<1e-7)return null
  // Translate the wrist target into the old shoulder frame, solve and translate back.
  const {pose}=steer(chain,move.clone().negate().toArray())
  for(const j of [pose.upper,pose.lower])j.p=p(j).add(move).toArray()
  const next=structuredClone(chain)
  next.collar.q=delta.multiply(q(collar.q)).normalize().toArray()
  next.upper=pose.upper
  next.lower=pose.lower
  return next
}

function sample(base,degrees){
  const pose=swing(base,degrees)
  if(!pose)return null
  const {collar,upper,lower,hand}=pose
  const shift=minus(upper,base.upper).multiplyScalar(1000)
  return {pose,degrees,shift,offset:mm(lower,base.lower),clavicle:q(collar.q),
    root:relative(collar,upper),elbow:relative(upper,lower),wrist:relative(lower,hand)}
}
function transition(a,b){
  return {elbow:angle(a.elbow,b.elbow),wrist:angle(a.wrist,b.wrist),
    shoulder:angle(a.root,b.root),collar:angle(a.clavicle,b.clavicle),
    travel:mm(a.pose.lower,b.pose.lower)}
}
function stats(nodes){
  const rows=nodes.map((x,i)=>({tick:i,...transition(nodes[Math.max(0,i-1)],x),degrees:x.degrees,
    upperMM:x.shift.length(),lowerMM:x.offset}))
  const peaks={}
  for(const k of ['elbow','wrist','shoulder','collar','travel','upperMM','lowerMM']){
    const row=rows.reduce((a,b)=>a[k]>=b[k]?a:b)
    peaks[k]={tick:row.tick,value:row[k]}
  }
  return {peaks,rows}
}

// Each layer includes the unmodified pose. Off-grid source rotations are
// preserved exactly when a change would require breaking the speed budget.
export function ease(chain,{fps,allowed,limitDps=480,arcDeg=4,steps=32,maxShiftMM=12,
  maxElbowMM=35,spareDeg=0}){
  need(Array.isArray(chain)&&chain.length>=2&&Number.isFinite(fps)&&fps>0&&fps<=240&&
    Array.isArray(allowed)&&allowed.length===chain.length&&allowed.every(v=>typeof v==='boolean')&&
    Number.isSafeInteger(steps)&&steps>=1&&steps<=96&&[limitDps,arcDeg,maxShiftMM,maxElbowMM].every(x=>Number.isFinite(x)&&x>0)&&
    arcDeg<90&&Number.isFinite(spareDeg)&&spareDeg>=0,'无效的试拍参数')
  const base=chain.map(c=>sample(c,0))
  const before=stats(base)
  const target=limitDps/fps
  const caps=before.peaks
  let previous=[{...base[0],cost:0,previous:null}]
  for(let i=1;i<chain.length;i++){
    const nodes=[base[i]]
    if(allowed[i]&&i<chain.length-1){
      for(let k=1;k<=steps;k++)for(const sign of [-1,1]){
        const node=sample(chain[i],sign*k*arcDeg/steps)
        if(node&&node.shift.length()<=maxShiftMM&&node.offset<=maxElbowMM)nodes.push(node)
      }
    }
    const reachable=[]
    for(const node of nodes){
      let best=Infinity,from=null
      for(const last of previous){
        const m=transition(last,node)
        if(['wrist','shoulder','collar'].some(k=>m[k]>caps[k].value+spareDeg+1e-7)||
            m.travel>caps.travel.value+1e-5||m.elbow>caps.elbow.value+1e-7)continue
        const loss=last.cost+Math.max(0,m.elbow-target)**2+
          .002*node.shift.lengthSq()+.0002*node.offset**2+.002*node.shift.distanceToSquared(last.shift)
        if(loss<best){best=loss;from=last}
      }
      if(from)reachable.push({...node,cost:best,previous:from})
    }
    need(reachable.length,'无可达的肩带姿势')
    previous=reachable
  }
  const picked=[]
  for(let node=previous[0];node;node=node.previous)picked.push(node)
  picked.reverse()
  const after=stats(picked)
  return {fps,limitDps,before,after,changed:after.rows.filter(r=>r.degrees).map(r=>r.tick),poses:picked.map(n=>n.pose)}
}
