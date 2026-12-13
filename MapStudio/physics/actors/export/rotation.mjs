import {add,axisAngle,clamp,compose,cross,dot,inv,len,mul,rotate,sub,unit} from '../math.mjs'

const X=[1,0,0], Y=[0,1,0], Z=[0,0,1]
export const identity=[0,0,0,1]
export function normalize(q){
  const norm=len(q)
  return q.map(x=>x/norm)
}

// Minimal rotation, including a deterministic perpendicular for a half turn.
function swing(a,b){
  const v=cross(a,b), s=len(v), c=dot(a,b)
  if(s>1e-12) return axisAngle(mul(v,1/s),Math.atan2(s,c))
  if(c>=0) return identity
  return axisAngle(unit(cross(a,Math.abs(a[0])<.8?X:Y)), Math.PI)
}

// Carry the previous local frame along the new direction without adding roll.
export function aim(previous,rest,target){
  return normalize(compose(swing(rotate(previous,rest),unit(target)),previous))
}

// Orient +X toward the actor's left and +Y along the projected up vector.
// A flat crossbar (e.g. a T-pose) needs the trunk to disambiguate roll.
export function body(j,hips,tick){
  const base=hips?j.Pelvis:j.Chest
  const left=hips?j.LeftThigh:j.LeftUpperArm, right=hips?j.RightThigh:j.RightUpperArm
  const x=sub(left,right)
  const y=mul(add(sub(left,base),sub(right,base)),hips?-1:1)
  let normal=cross(unit(x),y)
  if(len(normal)<1e-7) normal=cross(unit(x),hips?sub(j.Spine,base):sub(base,j.Spine))
  if(len(x)<1e-7 || len(normal)<1e-7)
    throw RangeError(`frame ${tick} ${hips?'Pelvis':'Chest'}: degenerate body axes`)
  const q=swing(X,unit(x)), [_,s,c]=rotate(inv(q),unit(normal))
  return normalize(compose(q,axisAngle(X,Math.atan2(-s,c))))
}

const axes=[X,Y,Z], letters='XYZ'
const orders=['ZXY','XYZ','YZX','XZY','ZYX','YXZ'].map(order=>[...order].map(c=>letters.indexOf(c)))
const near=(x,ref)=>x+2*Math.PI*Math.round((ref-x)/(2*Math.PI))

// Intrinsic a,b,c. Pick one order per curve with the best worst-case
// distance from gimbal lock. Use the nearer equivalent Euler branch.
export function curve(keys){
  const matrices=keys.map(q=>axes.map(e=>rotate(q,e))) // columns
  const score=([a,,c])=>matrices.reduce((v,m)=>Math.max(v,Math.abs(m[c][a])),0)
  let best=Infinity, choice
  for(const order of orders){
    const cost=score(order)
    if(cost<best){ choice=order; best=cost }
  }
  const [a,b,c]=choice, sign=(a+1)%3===b?1:-1
  let prev=[0,0,0]
  const angles=matrices.map(m=>{
    const cb=Math.hypot(m[b][a],m[a][a])
    const beta=Math.atan2(sign*clamp(m[c][a],-1,1),cb)
    let alpha=Math.atan2(-sign*m[c][b],m[c][c])
    let gamma=Math.atan2(-sign*m[b][a],m[a][a])
    if(cb<1e-10){
      gamma=prev[2]
      alpha=Math.atan2(sign*m[b][c],m[b][b])-Math.sign(beta)*sign*gamma
    }
    const unwrap=v=>v.map((x,i)=>near(x,prev[i]))
    const u=unwrap([alpha,beta,gamma]), v=unwrap([alpha+Math.PI,Math.PI-beta,gamma+Math.PI])
    prev=len(sub(u,prev))<=len(sub(v,prev))?u:v
    return prev.map(x=>x*180/Math.PI)
  })
  return {channels:choice.map(i=>letters[i]+'rotation').join(' '),angles}
}
