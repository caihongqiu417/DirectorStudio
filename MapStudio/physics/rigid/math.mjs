export const zero = [0, 0, 0], identity = [0, 0, 0, 1]
export const vec = ([x, y, z]) => ({x, y, z})
export const quat = ([x, y, z, w]) => ({x, y, z, w})
export const xyz = ({x, y, z}) => [x, y, z]
export const xyzw = ({x, y, z, w}) => [x, y, z, w]
export const add = (a,b) => a.map((v,i) => v+b[i])
export const sub = (a,b) => a.map((v,i) => v-b[i])
export const mul = (a,n) => a.map(v => v*n)
export const dot = (a,b) => a.reduce((s,v,i) => s+v*b[i],0)
export const cross = ([x,y,z],[a,b,c]) => [y*c-z*b,z*a-x*c,x*b-y*a]
export const length = a => Math.hypot(...a)
export const clamp = (x,l,h) => Math.max(l,Math.min(h,x))
export const cap = (v,m) => mul(v, Math.min(1, m/(length(v)||1)))
export const mix = (a,b,t) => add(a,mul(sub(b,a),t))
export const inv = ([x,y,z,w]) => [-x,-y,-z,w]

export function check(cond, message) {
  if (!cond) throw new RangeError(message)
}
export function finite(v,n=3) {
  check(Array.isArray(v) && v.length===n && v.every(Number.isFinite), 'Expected a finite '+n+'-vector')
  return v
}
export function positive(v) {
  check(Number.isFinite(v) && v>0, 'Expected a positive number, got '+v)
  return v
}
export function unit(v) {
  return mul(v, 1/positive(length(v)))
}
export function product(a,b) {
  return [...add(add(mul(a.slice(0,3),b[3]),mul(b.slice(0,3),a[3])),cross(a,b)),2*a[3]*b[3]-dot(a,b)]
}
export function rotate(q,v) {
  const t = mul(cross(q,v),2)
  return add(add(v,mul(t,q[3])),cross(q,t))
}
export function between(from,to) {
  const d = dot(from,to)
  if (d < -0.99999999) return [...unit(cross(from,Math.abs(from[0])<0.9?[1,0,0]:[0,1,0])),0]
  return unit([...cross(from,to),1+d])
}
export const qmix = (a,b,t) => unit(mix(a,dot(a,b)<0?mul(b,-1):b,t))
export function rotationVector(q) {
  const v = q.slice(0,3), s = length(v)
  return s < 1e-10 ? zero : mul(v,2*Math.atan2(s,Math.abs(q[3]))*(q[3]<0?-1:1)/s)
}
export function twist(q,axis) {
  const theta = 2*Math.atan2(dot(axis,q),q[3])
  return Math.atan2(Math.sin(theta),Math.cos(theta))
}
export const pos = b => xyz(b.translation())
export const rot = b => xyzw(b.rotation())
export const local = (b,p) => rotate(inv(rot(b)),sub(p,pos(b)))
export const worldPoint = (b,p) => add(pos(b),rotate(rot(b),p))
export const pose = b => ({position:pos(b), rotation:rot(b)})
export const blend = (a,b,t) => ({position:mix(a.position,b.position,t),rotation:qmix(a.rotation,b.rotation,t)})
