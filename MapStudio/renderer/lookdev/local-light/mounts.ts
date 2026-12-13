import * as T from 'three'
import { walker, type XYZ } from '../../../sdk/index.js'
import type { SceneView } from '../../set.js'
import type { Mount, SurfaceProbe } from './solver.js'
import { fixtureSize as size } from './fixtures.js'

const vec = (p: XYZ) => new T.Vector3(...p)
const up = new T.Vector3(0, 1, 0)

/** Rays terminate at a real visible receiver. Orthographic rays use
 * separate starts on the near plane. An empty view makes no contribution. */
export interface SightCamera {
  eye:XYZ
  rays:{start:XYZ;end:XYZ}[]
  hidesGuard?:(shape:Envelope)=>boolean
}

type Capsule={a:T.Vector3,b:T.Vector3,r:number}
export type Envelope={parts:Capsule[],bounds:T.Box3}
function envelope(m:Mount):Envelope {
  const top=vec(m.position)
  const parts:Capsule[]=[{a:top,b:top,r:Math.max(Math.hypot(size.lensRear,size.rearRadius),Math.hypot(size.lensFront,size.lensRadius))}]
  if (m.kind==='stand'&&m.height) {
    const base=top.clone().addScaledVector(up,-m.height),foot=base.clone().addScaledVector(up,size.footHeight)
    parts.push({a:top,b:foot,r:size.poleFoot},{a:foot,b:base,r:size.footRadius})
  } else if(m.normal) {
    const n=vec(m.normal),collar=top.clone().addScaledVector(n,-size.collarDepth),back=top.clone().addScaledVector(n,-size.standoff)
    parts.push({a:top,b:collar,r:size.bracketRadius},{a:collar,b:back,r:size.collarRadius})
  }
  const bounds=new T.Box3()
  for(const p of parts) bounds.union(new T.Box3().setFromPoints([p.a,p.b]).expandByScalar(p.r))
  return {parts,bounds}
}

/** Minimum squared distance between two finite segments, including the
 * point case at the lens and the near camera / visible receiver endpoints. */
function distanceToPart(ray:T.Ray,length:number,p:Capsule,closest:T.Vector3) {
  const distance=ray.distanceSqToSegment(p.a,p.b,closest)
  if(closest.distanceToSquared(ray.origin)<=length*length) return distance
  const endpoint=ray.at(length,closest)
  if(p.a===p.b) return endpoint.distanceToSquared(p.a)
  return new T.Line3(p.a,p.b).closestPointToPoint(endpoint,true,new T.Vector3()).distanceToSquared(endpoint)
}
export function rayHitsEnvelope(ray:T.Ray,length:number,shape:Envelope,margin=0):boolean {
  const closest=new T.Vector3()
  return shape.parts.some(p=>distanceToPart(ray,length,p,closest)<(p.r+margin)**2)
}
function overlap(a:Envelope,b:Envelope) {
  if(!a.bounds.intersectsBox(b.bounds)) return false
  return a.parts.some(p=>{
    const axis=p.b.clone().sub(p.a),length=axis.length(),ray=new T.Ray(p.a,axis.normalize())
    if(!length) return b.parts.some(q=>new T.Line3(q.a,q.b).closestPointToPoint(p.a,true,new T.Vector3()).distanceToSquared(p.a)<(p.r+q.r)**2 ||
      q.a.distanceToSquared(p.a)<(p.r+q.r)**2)
    return rayHitsEnvelope(ray,length,b,p.r)
  })
}

/** Opaque mesh intersection from either side, with the two optical endpoints
 * excluded. CPU silhouette of an alpha-masked occluder is conservative.
 * Receiver sampling itself uses the alpha-tested GPU surface pass. */
export function opticalSpace(view: SceneView) {
  view.root.updateMatrixWorld(true)
  const ray = new T.Raycaster()
  ray.firstHitOnly = true
  const solids: T.Mesh[] = []
  const owners = new Map<T.Object3D,string>()
  for (const part of view.parts) part.root.traverse(o=>owners.set(o,part.node.id))
  view.root.traverseVisible(o=>{
    if (!(o instanceof T.Mesh) || o.userData.detail || o.userData.water) return
    const owner = view.site.byId.get(owners.get(o) ?? '')
    if (owner?.body.kind === 'light') return
    if ((Array.isArray(o.material)?o.material:[o.material]).every(m=>!m.visible || m.transparent && m.opacity < .3)) return
    solids.push(o)
  })
  function first(start: T.Vector3, direction: T.Vector3, range: number, near = .012) {
    ray.set(start,direction)
    ray.near = near
    ray.far = range
    return ray.intersectObjects(solids, false)[0]
  }
  // Beam/cone search revisits the same segment for successive settings.
  const cache = new Map<string,boolean>()
  function visible(source: XYZ, receiver: XYZ) {
    const key = source.join(',')+'/'+receiver.join(',')
    const cached = cache.get(key)
    if (cached !== undefined) return cached
    const start = vec(source), end = vec(receiver)
    const direction = end.clone().sub(start), distance = direction.length()
    direction.normalize()
    const eps = Math.min(.022, distance*.01)
    const value = !first(start,direction,distance-eps,eps) && !first(end,direction.negate(),distance-eps,eps)
    cache.set(key,value)
    return value
  }
  function attachment(hit: T.Intersection, direction: T.Vector3) {
    if (!hit.face) return
    const obj = hit.object, transform = obj.matrixWorld.clone()
    const id = hit.instanceId !== undefined ? obj.userData.ids?.[hit.instanceId] : owners.get(obj)
    if (obj instanceof T.InstancedMesh && hit.instanceId !== undefined) {
      const instance = new T.Matrix4()
      obj.getMatrixAt(hit.instanceId,instance)
      transform.multiply(instance)
    }
    const normal = hit.face.normal.clone().applyNormalMatrix(new T.Matrix3().getNormalMatrix(transform))
    const backface=normal.dot(direction)>0
    if (backface) normal.negate()
    // Cutout foliage cannot support a wall bracket or a stand.
    const mat = (obj as T.Mesh).material
    const material = Array.isArray(mat) ? mat[hit.face.materialIndex] : mat
    if (material.alphaTest>0 || material.transparent && material.opacity<.9) return
    return {point:hit.point,normal,backface,id:id as string|undefined, name:view.site.byId.get(id)?.name ?? '地表'}
  }
  return { first, visible, attachment }
}

type OpticalSpace = ReturnType<typeof opticalSpace>

/** Use the same pad and pole dimensions for initial placement and manual
 * relocation. The first downward hit is the proposed foot's support. */
export function standAt(space: OpticalSpace, position: XYZ): Mount | undefined {
  const head=vec(position), down=up.clone().negate()
  const hit=space.first(head,down,6)
  if (!hit || hit.distance<.36) return
  const centre=space.attachment(hit,down)
  if (!centre || centre.backface || centre.normal.y<.97) return
  const seated=[[.15,0],[-.15,0],[0,.15],[0,-.15]].every(([x,z])=>{
    const next=space.first(head.clone().add(new T.Vector3(x,0,z)),down,hit.distance+.025)
    const contact=next && space.attachment(next,down)
    return next && contact && !contact.backface && contact.normal.y>=.97 && Math.abs(hit.distance-next.distance)<.025
  })
  if (seated) return {position,kind:'stand',height:hit.distance,source:'立灯 · '+centre.name}
}

/** At a 14 cm standoff the 7 cm collar must sit flush on the wall/soffit.
 * Reject brackets over an opening and moves into the back of a solid mesh. */
export function bracketAt(space: OpticalSpace, position: XYZ, outward: XYZ): Mount | undefined {
  const head=vec(position), inward=vec(outward).normalize().negate()
  const hit=space.first(head,inward,.153)
  if (!hit || Math.abs(hit.distance-.14)>.012) return
  const centre=space.attachment(hit,inward)
  if (!centre || centre.normal.y>.55 || centre.backface || inward.dot(centre.normal)>-.985) return
  const tangent=centre.normal.clone().cross(Math.abs(centre.normal.y)<.9?up:new T.Vector3(1,0,0)).normalize()
  const cross=centre.normal.clone().cross(tangent).normalize()
  const supported=[tangent,cross,tangent.clone().negate(),cross.clone().negate()].every(side=>{
    const h=space.first(head.clone().addScaledVector(side,.066),inward,.153)
    const sample=h && space.attachment(h,inward)
    return h && sample && !sample.backface && Math.abs(h.distance-.14)<.012 && sample.normal.dot(centre.normal)>.985
  })
  if (supported) return {position,normal:centre.normal.toArray(),kind:'surface',
    source:(centre.normal.y<-.65?'顶装 · ':'壁装 · ')+centre.name}
}

/** Search from visible receiver surfaces. A wall/soffit must actually be hit.
 * A freestanding lamp requires a clear vertical pole and a supported base. */
export function surveyMounts(space: ReturnType<typeof opticalSpace>, samples: SurfaceProbe[], eye: XYZ,
  cameras: SightCamera[],existingMounts:Mount[]) {
  if (!samples.length) return {mounts:[],canInstall:()=>false,mountIssue:'未找到可见受光面。'}
  const centre = samples.reduce((p,s)=>p.add(vec(s.point)),new T.Vector3()).multiplyScalar(1/samples.length)
  const ordered = samples.slice().sort((a,b)=>centre.distanceToSquared(vec(a.point))-centre.distanceToSquared(vec(b.point)))
  const extent = Math.max(.3, Math.min(12, centre.distanceTo(vec(ordered[Math.floor((ordered.length-1)*.8)].point))))
  // Probe the middle and two separated visible points. A centroid alone can
  // lie behind a curved receiver, inside a solid or in the middle of a doorway.
  const origins = [ordered[0], ordered.at(-1)!]
  const distinct = ordered.reduce((best,s) => {
    const nearest = (p: SurfaceProbe) => Math.min(...origins.map(v=>vec(v.point).distanceToSquared(vec(p.point))))
    return nearest(s)>nearest(best)?s:best
  },ordered[0])
  origins.push(distinct)
  const mounts: Mount[] = []
  function add(m: Mount) {
    if (!mounts.some(n=>vec(n.position).distanceToSquared(vec(m.position))<.14**2)) mounts.push(m)
  }
  for (const sample of origins) {
    const normal = vec(sample.normal).normalize()
    const origin = vec(sample.point).addScaledVector(normal,.045)
    const forward = normal.clone().setY(0)
    if (forward.lengthSq()<.1) forward.copy(vec(eye).sub(origin)).setY(0)
    if (forward.lengthSq()<.0001) forward.set(0,0,1)
    forward.normalize()
    const sides = [forward.clone(), forward.clone().applyAxisAngle(up,Math.PI/2),
      forward.clone().applyAxisAngle(up,-Math.PI/2),forward.clone().negate()]
    // Also cast toward soffits obliquely. The vertical ray from a recessed
    // receiver can strike the receiver's crown before it reaches a ceiling.
    // A full ring of incident azimuths for each elevation, oriented by the
    // sampled face. Searching one cross often misses the diagonally offset
    // area of a ceiling that can see into a recessed or sloping receiver.
    const azimuths=Array.from({length:8},(_,i)=>forward.clone().applyAxisAngle(up,i*Math.PI/4))
    const directions=[up,...[.30,.85,2.2].flatMap(rise=>azimuths.map(v=>v.clone().addScaledVector(up,rise).normalize()))]
    for (const direction of directions) {
      if(direction.dot(normal)<=.025) continue
      const hit = space.first(origin,direction,4+extent*4)
      if (!hit || hit.distance<.48) continue
      const support = space.attachment(hit,direction)
      if (!support || support.normal.y>.55) continue
      const position: XYZ = support.point.clone().addScaledVector(support.normal,.14).toArray()
      if (!space.visible(position,sample.point)) continue
      const bracket=bracketAt(space,position,support.normal.toArray())
      if (bracket) add(bracket)
    }
    // Place beside the selected surface. Search the actual floor or top plane
    // using the proposed head height so overhead walls cannot become its feet.
    for (const side of [sides[1], sides[2], forward]) {
      const head = origin.clone().addScaledVector(forward,Math.min(3,.65+extent*.6))
        .addScaledVector(side,Math.min(3.6,.5+extent*.72)).addScaledVector(up,Math.min(3.1,1.25+.43*extent))
      const position: XYZ = head.toArray()
      if (!space.visible(position,sample.point)) continue
      const stand=standAt(space,position)
      if (stand) add(stand)
    }
  }
  // Test the volume the fixture will actually occupy between the eye and the
  // painted geometry. Include the pole down to the support, not just the lens.
  const coverage=cameras.map(c=>({
    eye:vec(c.eye),hidesGuard:c.hidesGuard,rays:c.rays.map(segment=>{
      const camera=vec(segment.start),to=vec(segment.end).sub(camera)
      return {length:to.length(),ray:new T.Ray(camera,to.normalize())}
    })
  }))
  const existing=existingMounts.map(envelope)
  const records=new Map<Mount,{shape:Envelope,hidden:Set<number>[]}>()
  const permitted:Mount[]=[]
  for(const m of mounts) {
    const shape=envelope(m)
    if(existing.some(other=>overlap(shape,other)))continue
    if(coverage.some(c=>c.hidesGuard?.(shape)))continue
    const [x,y,z]=m.position
    if(m.kind==='stand'&&coverage.some(c=>c.eye.y>=y-(m.height??0)&&c.eye.y-walker.height<y&&
      Math.hypot(c.eye.x-x,c.eye.z-z)<walker.radius+size.footRadius))continue
    const hidden=coverage.map(c=>new Set(c.rays.flatMap(({ray,length},i)=>rayHitsEnvelope(ray,length,shape)?[i]:[])))
    m.sightOcclusion=Math.max(0,...hidden.map((set,i)=>set.size/Math.max(1,coverage[i].rays.length)))
    if(m.sightOcclusion>.015)continue
    permitted.push(m);records.set(m,{shape,hidden})
  }
  function canInstall(m:Mount,installed:readonly Mount[]) {
    const next=records.get(m)
    if(!next)return false
    const others=installed.filter(p=>p!==m).map(p=>records.get(p)!)
    if(others.some(p=>!p||overlap(next.shape,p.shape)))return false
    return !coverage.some((c,i)=>{
      const union=new Set(next.hidden[i])
      for(const p of others) for(const index of p.hidden[i]) union.add(index)
      return union.size>c.rays.length*.015
    })
  }
  return {mounts:permitted,canInstall,mountIssue:permitted.length?undefined:
    mounts.length?'测得的安装位置会挡住主体、高亮背景、保护物或行走机位，或与已有灯具重叠。':
      '选区前方未找到能照到表面且有完整承托的灯位。'}
}
