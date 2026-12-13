export const add = (a,b) => [a[0]+b[0],a[1]+b[1],a[2]+b[2]]
export const sub = (a,b) => [a[0]-b[0],a[1]-b[1],a[2]-b[2]]
export const mul = (a,s) => [a[0]*s,a[1]*s,a[2]*s]
export const dot = (a,b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
export const cross = (a,b) => [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]
export const len = a => Math.hypot(...a)
export const dist = (a,b) => len(sub(a,b))
export const unit = (a,fallback=[0,1,0]) => len(a)>1e-9 ? mul(a,1/len(a)) : fallback
export const flat = p => [p[0],0,p[2]]
export const clamp = (a,lo=0,hi=1) => Math.min(Math.max(a,lo),hi)
export const mix = (a,b,t) => add(a,mul(sub(b,a),t))
export const ease = x => clamp(x)**2*(3-2*clamp(x))
export const inv = ([x,y,z,w]) => [-x,-y,-z,w]
export function rotate(q,v) {
  const t=mul(cross(q,v),2)
  return add(v,add(mul(t,q[3]),cross(q,t)))
}
export function compose(a,b) {
  return [...add(add(mul(a,b[3]),mul(b,a[3])),cross(a,b)),a[3]*b[3]-dot(a,b)]
}
export function axisAngle(axis,rad) {
  return [...mul(axis,Math.sin(rad/2)),Math.cos(rad/2)]
}
