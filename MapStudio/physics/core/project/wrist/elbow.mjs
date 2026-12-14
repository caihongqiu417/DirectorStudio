// Apply after the host's final hand placement. All inputs are world transforms
// in the same orthonormal frame. No pose or package is mutated.
const vector=p=>[p?.x,p?.y,p?.z]
const diff=(a,b)=>a.map((v,i)=>v-b[i])
const norm=v=>Math.hypot(...v)
const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0)
function unit(a){
  const n=norm(a)
  if(!a.every(Number.isFinite)||!(n>1e-10))throw Error('骨轴或旋转无效')
  return a.map(v=>v/n)
}
function turn(before,after){
  const a=unit(before),b=unit(after)
  const [x,y,z]=a,[u,v,w]=b
  return unit([y*w-z*v,z*u-x*w,x*v-y*u,1+dot(a,b)])
}
function multiply([x,y,z,w],q){
  const [i,j,k,l]=unit([...vector(q),q?.w])
  return {x:w*i+x*l+y*k-z*j,y:w*j-x*k+y*l+z*i,z:w*k+x*j-y*i+z*l,w:w*l-x*i-y*j-z*k}
}
export function sampleElbow(plan,copy,tick,pose){
  if(typeof copy!=='string'||copy!==plan?.copy||!Number.isInteger(tick)||!Array.isArray(plan.requests))
    throw Error('手臂记录与作品不匹配')
  const matches=plan.requests.filter(r=>r.tick===tick)
  if(!matches.length)return null
  if(matches.length!==1)throw Error('重复的肘部目标')
  const [a,b,c,d]=[pose.shoulder,pose.elbow,pose.wrist,matches[0].elbow].map(vector)
  const u=diff(b,a),v=diff(c,b),p=diff(d,a),q=diff(c,d)
  if(Math.max(Math.abs(norm(u)-norm(p)),Math.abs(norm(v)-norm(q)))>1e-5)
    throw Error('演员骨长或位置已改变')
  return {shoulderRotation:multiply(turn(u,p),pose.shoulderRotation),
    forearmRotation:multiply(turn(v,q),pose.forearmRotation),wristRotation:{...pose.wristRotation}}
}
