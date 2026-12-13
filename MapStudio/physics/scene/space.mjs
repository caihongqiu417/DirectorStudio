import { Matrix4, Quaternion, Vector3, Euler } from 'three'

export const zero = [0,0,0], one = [1,1,1], identity = [0,0,0,1]
export const rad = Math.PI / 180
export function check(ok, message) { if (!ok) throw Error(message) }
export function vector(v, n = 3) {
  const a = Array.isArray(v) ? [...v] : [v?.x,v?.y,v?.z,v?.w].slice(0,n)
  check(a.length === n && a.every(Number.isFinite), 'Invalid vector ' + JSON.stringify(v))
  return a
}
export function unitQ(q) {
  const a = vector(q,4), length = Math.hypot(...a)
  check(Math.abs(length-1) < 1e-4, 'Non-unit quaternion')
  return a.map(k=>k/length)
}
export function normal(value) {
  if (!value) return null
  const a = vector(value), d = Math.hypot(...a)
  return d < 1e-8 ? null : a.map(k=>k/d)
}
export function pose(position, rotation = identity, scale = one) {
  scale = vector(scale)
  check(scale.every(k=>Math.abs(k) > 1e-9), 'Singular transform')
  return {position:vector(position), rotation:unitQ(rotation), scale}
}
export function matrix(t) {
  return new Matrix4().compose(new Vector3(...t.position),new Quaternion(...t.rotation),new Vector3(...t.scale))
}
export function decompose(m) {
  const p = new Vector3(), q = new Quaternion(), s = new Vector3()
  m.decompose(p,q,s)
  const t = pose(p,q,s)
  check(matrix(t).elements.every((v,i)=>Math.abs(v-m.elements[i])<1e-5),'Shear cannot be represented by TRS')
  return t
}
export function worldPoint(t, local) {
  return new Vector3(...local).applyMatrix4(matrix(t)).toArray()
}
export function worldNormal(t, n) {
  if (!n) return null
  return new Vector3(...n).divide(new Vector3(...t.scale)).applyQuaternion(new Quaternion(...t.rotation)).normalize().toArray()
}
// Conversion is its own inverse except for centimetres. Angular vectors are axial.
export function unityPoint(v) { const [x,y,z] = vector(v); return [-x,y,z] }
export function unityEuler(v) {
  const [x,y,z] = vector(v)
  return new Quaternion().setFromEuler(new Euler(x*rad,-y*rad,-z*rad,'YXZ')).toArray()
}
export function hostPose(host,{position,rotation,scale = one},outbound = false) {
  const [x,y,z] = vector(position), [i,j,k,w] = unitQ(rotation), [a,b,c] = vector(scale)
  if (host === 'unity' || host === 'director') return pose([-x,y,z],[i,-j,-k,w],[a,b,c])
  check(host === 'unreal','Unknown host ' + host)
  return pose([x,z,y].map(v=>v*(outbound?100:.01)),[-i,-k,-j,w],[a,c,b])
}
export function unique(items, what) {
  const ids = new Set()
  for (const {id} of items) {
    check(typeof id==='string' && id.length && !ids.has(id),'Missing or duplicate '+what+' ID '+id)
    ids.add(id)
  }
}
