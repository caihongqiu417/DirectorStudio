import * as T from 'three'
import type { Node, View, XYZ, XZ } from '../../../sdk/index.js'
import { makeCamera, type Viewport } from '../../viewport.js'
import { atPixel, surfaceSampler, unpack, type SurfaceFrame } from '../../surfaces.js'
import { mountNote, type LightSurvey, type SurfaceProbe } from './solver.js'
import { bracketAt, opticalSpace, rayHitsEnvelope, standAt, surveyMounts, type Envelope, type SightCamera } from './mounts.js'
import { mountRecord } from './fixtures.js'
export { installLocalLights } from './fixtures.js'

export interface LightSelection {
  ids?: string[]
  protectIds?: string[]
  /** Additional camera stations along the intended review or walk path.
   * Omission uses the project's saved cameras. The brush view always counts. */
  reviewViews?: View[]
  mask?: {
    trace: XZ[]
    tool: 'loop'|'brush'
    /** Brush radius as a fraction of the image height. */
    radiusUV?: number
    view: View
    /** MRT captured when the user made the stroke, at its saved camera. */
    frame?: SurfaceFrame
  }
}
export interface ShadedProbe extends SurfaceProbe {
  uv: XZ
  rgb: XYZ
  baselineLuma: number
}
export interface ShadedSurvey extends LightSurvey {
  probes: ShadedProbe[]
  reviewedStations: number
}
export interface VisibleObject { id:string; name:string; sourceId:string; pixels:number }

/** Reconstruct the support specification from scene geometry at the proposed
 * world-space lamp head. The caller stages position and note in one SDK op. */
export function remeasureMount(viewport: Viewport, node: Node, newPosition: XYZ): string {
  const record=mountRecord(node.note)
  if (!record || node.body.kind!=='light') return node.note
  if (!newPosition.every(Number.isFinite)) throw Error('灯头位置需要有效的米制坐标。')
  const scene=viewport.active
  if (!scene || !viewport.isReady) throw Error('请等视口完成加载后再移动灯具。')
  const space=opticalSpace(scene)
  if (record.kind==='stand') {
    const support=standAt(space,newPosition)
    if (!support) throw Error('新灯位下方需要可完整承托直径 0.31 米脚座的平面，灯头至支点须在 0.36–6 米内。')
    return mountNote(support)
  }
  if (!record.normal) throw Error('灯座缺少安装面法线，请重新布置安装点。')
  const support=bracketAt(space,newPosition,record.normal)
  if (!support) throw Error('新灯位的墙面或顶面须与灯头相距 0.14 米，并能完整承托原朝向的圆形安装座。')
  return mountNote(support)
}

/** Match the original fragment by stable object ID (special ID for land and
 * water), axial depth and normal. A foreground lamp may occupy the same UV.
 * Reprojection uses normalized upper-left pixel centres after a resize. */
export function retainedSurface(old: SurfaceFrame, next: SurfaceFrame, x: number, y: number): boolean {
  const rx=(x+.5)*old.width/next.width,ry=(y+.5)*old.height/next.height
  const k=4*(Math.floor(ry)*old.width+Math.floor(rx)),j=4*(y*next.width+x)
  const a=unpack(old.id,k),b=unpack(next.id,j)
  if (!a || !b || (a<3 || b<3 ? a!==b : old.keys[a]!==next.keys[b])) return false
  const z=unpack(old.depth,k),depth=unpack(next.depth,j)
  if (!z || !depth) return false
  // At unchanged resolution both depths are millimetre quantised. After
  // resize, estimate the shift using adjacent samples on the same surface.
  // Cap the allowance at 2 cm so a steep silhouette cannot admit another face.
  let tolerance=2
  if (old.width!==next.width || old.height!==next.height) {
    const ox=Math.floor(rx),oy=Math.floor(ry)
    for (const [dx,dy] of [[1,0],[0,1],[-1,0],[0,-1]]) {
      if (ox+dx<0 || ox+dx>=old.width || oy+dy<0 || oy+dy>=old.height) continue
      const n=k+4*(dx+dy*old.width)
      if (unpack(old.id,n)!==a) continue
      const shift=dx ? Math.abs(rx-ox-.5) : Math.abs(ry-oy-.5)
      tolerance=Math.min(20,tolerance+Math.abs(unpack(old.depth,n)-z)*shift)
    }
  }
  if (Math.abs(z-depth)>tolerance) return false
  let delta=0
  for(let c=0;c<3;c++) delta+=(old.normal[k+c]-next.normal[j+c])**2
  return delta<=(2*127.5*Math.sin(Math.PI/36))**2 // 10° maximum normal drift
}

/** Counts the actual frontmost fragments, including individual scatter IDs. */
export function visibleObjects(viewport: Viewport, view?: View): VisibleObject[] {
  const scene = viewport.active
  if (!scene) throw Error('请先加载工程。')
  const frame = viewport.measure(view)
  const counts = new Uint32Array(frame.keys.length)
  for (let i=0;i<frame.id.length;i+=4) counts[unpack(frame.id,i)]++
  return frame.keys.flatMap((id,k)=>{
    const n = id && scene.site.byId.get(id)
    return n && counts[k] ? [{id:n.id,name:n.name,sourceId:n.sourceId,pixels:counts[k]}] : []
  }).sort((a,b)=>b.pixels-a.pixels)
}

function raster(mask: NonNullable<LightSelection['mask']>, width: number, height: number) {
  if (!mask.trace.length || mask.tool==='loop' && mask.trace.length<3) throw Error('请绘制完整的局部选区。')
  const sheet=document.createElement('canvas')
  sheet.width=width
  sheet.height=height
  const ctx=sheet.getContext('2d',{willReadFrequently:true})!
  ctx.fillStyle=ctx.strokeStyle='#fff'
  ctx.lineCap=ctx.lineJoin='round'
  const radius=Math.max(.5,(mask.radiusUV ?? .018)*height)
  ctx.lineWidth=2*radius
  ctx.beginPath()
  mask.trace.forEach(([u,v],i)=>{
    if (!Number.isFinite(u+v)) throw Error('笔迹包含无效画面坐标。')
    if (i) ctx.lineTo(u*width,v*height)
    else ctx.moveTo(u*width,v*height)
  })
  if (mask.tool==='loop') {ctx.closePath();ctx.fill('evenodd')}
  else if (mask.trace.length===1) {
    const [u,v]=mask.trace[0]
    ctx.arc(u*width,v*height,radius,0,Math.PI*2)
    ctx.fill()
  } else ctx.stroke()
  return ctx.getImageData(0,0,width,height).data
}

// Shade at the brush's bound camera, even if the artist has orbited since.
// Restore their framing immediately. This leaves selection decorations out
// of both the measured pixel colour and the geometry buffers.
export function picture(viewport: Viewport, view: View, frame: SurfaceFrame) {
  const scene=viewport.active!
  const camera=makeCamera(view)
  const gl=viewport.gl
  const sheet=document.createElement('canvas')
  sheet.width=frame.width
  sheet.height=frame.height
  const ctx=sheet.getContext('2d',{willReadFrequently:true})!
  try {
    if (view.ortho || scene.blank) gl.render(scene.scene,camera)
    else viewport.film.render(gl,scene.scene,camera,scene.lighting,viewport.pass==='beauty')
    ctx.drawImage(viewport.canvas,0,0,sheet.width,sheet.height)
  } finally { viewport.draw() }
  return ctx.getImageData(0,0,sheet.width,sheet.height).data
}

const linear=Array.from({length:256},(_,i)=> {
  const c=i/255
  return c<=.04045 ? c/12.92 : ((c+.055)/1.055)**2.4
})
const luma=(rgb: Uint8ClampedArray,i:number) => .2126*linear[rgb[i]]+.7152*linear[rgb[i+1]]+.0722*linear[rgb[i+2]]

function reservoir(capacity:number) {
  const pixels:number[]=[]
  let seen=0,seed=17331
  return {
    pixels,
    add(i:number) {
      ++seen
      if (pixels.length<capacity) pixels.push(i)
      else {
        seed=(Math.imul(1664525,seed)+1013904223)>>>0
        const k=Math.floor(seed/4294967296*seen)
        if (k<capacity) pixels[k]=i
      }
    }
  }
}

function cameraRays(view: View, points: XYZ[],hidesGuard:SightCamera['hidesGuard']): SightCamera {
  const camera=makeCamera(view)
  return {eye:view.eye,hidesGuard,rays:points.map(end=>{
    if (!view.ortho) return {start:view.eye,end}
    const near=new T.Vector3(...end).project(camera)
    near.z=-1
    return {start:near.unproject(camera).toArray(),end}
  })}
}

/** Screen cells retain the most distant protected fragment in the cell,
 * including the sky. Every marked cell overlapping the fixture's projected
 * volume is tested. A half-cell diagonal expands the envelope to cover
 * subpixel edges of highlights and thin poles between test rays. */
function guardVisibility(view: View, frame: SurfaceFrame, rgb:Uint8ClampedArray, protectedKeys:boolean[]) {
  const factor=Math.min(1,320/Math.max(frame.width,frame.height))
  const w=Math.max(1,Math.round(frame.width*factor)),h=Math.max(1,Math.round(frame.height*factor))
  const depths=new Float32Array(w*h)
  const cam=makeCamera(view),forward=cam.getWorldDirection(new T.Vector3())
  let marked=false
  for(let y=0;y<frame.height;y++) for(let x=0;x<frame.width;x++){
    const i=4*(y*frame.width+x)
    if(!protectedKeys[unpack(frame.id,i)] && luma(rgb,i)<.72)continue
    const cell=Math.floor(y*h/frame.height)*w+Math.floor(x*w/frame.width)
    depths[cell]=Math.max(depths[cell],unpack(frame.depth,i)/1000||cam.far)
    marked=true
  }
  if(!marked)return undefined
  const ray=new T.Raycaster(),uv=new T.Vector2()
  return (shape:Envelope)=>{
    let left=1,right=-1,top=-1,bottom=1,zmax=0,zmin=Infinity
    for(const x of [shape.bounds.min.x,shape.bounds.max.x]) for(const y of [shape.bounds.min.y,shape.bounds.max.y])
      for(const z of [shape.bounds.min.z,shape.bounds.max.z]){
        const p=new T.Vector3(x,y,z).applyMatrix4(cam.matrixWorldInverse)
        zmin=Math.min(zmin,-p.z);zmax=Math.max(zmax,-p.z)
        p.applyMatrix4(cam.projectionMatrix)
        left=Math.min(left,p.x);right=Math.max(right,p.x);bottom=Math.min(bottom,p.y);top=Math.max(top,p.y)
      }
    if(zmax<cam.near || zmin>cam.far)return false
    if(zmin<cam.near){left=-1;right=1;bottom=-1;top=1}
    const x0=Math.max(0,Math.floor((left+1)*w*.5)-1),x1=Math.min(w-1,Math.ceil((right+1)*w*.5)+1)
    const y0=Math.max(0,Math.floor((1-top)*h*.5)-1),y1=Math.min(h-1,Math.ceil((1-bottom)*h*.5)+1)
    const margin=(view.ortho??(2*zmax*Math.tan(view.fov*Math.PI/360)))/h*Math.SQRT1_2
    for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
      const z=depths[y*w+x]
      if(!z||z<zmin-margin)continue
      ray.setFromCamera(uv.set((x+.5)*2/w-1,1-(y+.5)*2/h),cam)
      const length=z/Math.max(.001,ray.ray.direction.dot(forward))
      if(rayHitsEnvelope(ray.ray,length,shape,margin))return true
    }
    return false
  }
}

function otherSightlines(viewport: Viewport, current: View, views: View[], targets: ShadedProbe[],
  subjects: Set<string|undefined>,protect:(id:string|null)=>boolean): SightCamera[] {
  const scene=viewport.active!, cameras:SightCamera[]=[]
  const key=(v:View)=>JSON.stringify([v.eye,v.target,v.fov,v.aspect,v.ortho])
  const seen=new Set([key(current)])
  let sampler:ReturnType<typeof surfaceSampler>|undefined
  try {
    for (const v of views) {
      const identity=key(v)
      if (seen.has(identity)) continue
      seen.add(identity)
      const cam=makeCamera(v)
      // A camera that has turned away can see the stand against a bright
      // exterior even if the painted object is completely out of frame.
      sampler??=surfaceSampler(viewport.gl,scene)
      const height=Math.max(1,Math.round(320/Math.max(1,v.aspect)))
      const f=sampler.capture(cam,Math.max(1,Math.round(height*v.aspect)),height,viewport.cache.clock.value)
      const hidesGuard=guardVisibility(v,f,picture(viewport,v,f),f.keys.map(protect))
      const sample=reservoir(96),keys=f.keys.map(id=>!!id&&subjects.has(id))
      for (let p=0;p<f.width*f.height;p++) if (keys[unpack(f.id,4*p)]) sample.add(p)
      const points=sample.pixels.flatMap(p=>{
        const hit=atPixel(f,p%f.width,Math.floor(p/f.width))
        return hit ? [hit.point] : []
      })
      for (const target of targets) {
        const world=new T.Vector3(...target.point)
        const ndc=world.clone().project(cam)
        if (Math.max(Math.abs(ndc.x),Math.abs(ndc.y),Math.abs(ndc.z))>=1) continue
        const x=Math.floor((ndc.x+1)*f.width*.5),y=Math.floor((1-ndc.y)*f.height*.5)
        const i=4*(y*f.width+x),index=unpack(f.id,i)
        if (!index || (f.keys[index]??undefined)!==target.objectId) continue
        const depth=-world.applyMatrix4(cam.matrixWorldInverse).z
        // One small-buffer pixel of transverse uncertainty on an inclined
        // surface. The actual visible point is used to terminate the ray.
        const pitch=(v.ortho??(2*depth*Math.tan(v.fov*Math.PI/360)))/height
        if (Math.abs(depth-unpack(f.depth,i)/1000)>2*pitch+.003) continue
        const hit=atPixel(f,x,y)
        if (hit) points.push(hit.point)
      }
      if (points.length || hidesGuard) cameras.push(cameraRays(v,points,hidesGuard))
    }
  } finally {sampler?.dispose()}
  return cameras
}

/** Pixel membership is per stroke AND visible surface, never inferred by
 * expanding a painted fragment to the whole object. Terrain can be painted.
 * Protection overrides a stroke and includes bright sky through openings. */
export function gather(viewport: Viewport, selection: LightSelection, shot?: View): ShadedSurvey {
  const scene=viewport.active
  if (!scene || !viewport.isReady) throw Error('请等视口完成加载。')
  if (viewport.pass!=='beauty') throw Error('请切到成景视图后测量局部受光。')
  const view=selection.mask?.view ?? shot ?? viewport.view()
  const frame=viewport.measure(view)
  const {width:w,height:h}=frame
  const color=picture(viewport,view,frame)
  const mask=selection.mask && raster(selection.mask,w,h)
  const targetIds=new Set(selection.ids), protectIds=new Set(selection.protectIds)
  const matches=(set:Set<string>,id:string|null) => !!id && (set.has(id)||set.has(scene.site.byId.get(id)?.sourceId ?? ''))
  const ids=frame.keys.map(id=>matches(targetIds,id))
  const protectedKeys=frame.keys.map(id=>matches(protectIds,id))
  const target=new Uint8Array(w*h)
  let xmin=w, xmax=-1, ymin=h, ymax=-1
  for (let y=0;y<h;y++) for (let x=0;x<w;x++) {
    const p=y*w+x,i=p*4,k=unpack(frame.id,i)
    if (!k || protectedKeys[k]) continue
    if (mask ? mask[i+3]>=128 && (!targetIds.size || ids[k]) : ids[k]) {
      if (selection.mask?.frame && !retainedSurface(selection.mask.frame,frame,x,y)) continue
      target[p]=1
      xmin=Math.min(x,xmin);xmax=Math.max(x,xmax)
      ymin=Math.min(y,ymin);ymax=Math.max(y,ymax)
    }
  }
  if (xmax<0) throw Error(selection.mask?.frame?'落笔时的可见表面已被遮挡、移开或设为保护，请重新圈选。':
    '选区里没有可调整的可见表面。请转向目标，或缩小保护区。')
  const chosen=reservoir(64), rim=reservoir(52), far=reservoir(36)
  const explicit=reservoir(40), highlights=reservoir(32)
  const mx=Math.max(w*.03,(xmax-xmin)*.38),my=Math.max(h*.03,(ymax-ymin)*.38)
  for (let y=0;y<h;y++) for (let x=0;x<w;x++) {
    const p=y*w+x,i=p*4,k=unpack(frame.id,i)
    if (target[p]) chosen.add(p)
    else if (protectedKeys[k]) explicit.add(p)
    else if (luma(color,i)>=.72) highlights.add(p)
    else if (k && x>=xmin-mx && x<=xmax+mx && y>=ymin-my && y<=ymax+my) rim.add(p)
    else if (k) far.add(p)
  }
  const worldMatrix=new T.Matrix4().fromArray(frame.cameraToWorld)
  const camera=makeCamera(view)
  const probe=(p:number,role:ShadedProbe['role']):ShadedProbe=>{
    const x=p%w,y=Math.floor(p/w),i=4*p
    const uv:XZ=[(x+.5)/w,(y+.5)/h]
    const hit=atPixel(frame,x,y)
    // Sky pixels constrain the final display but cannot receive a finite local
    // lamp. A point at the view far plane carries zero direct transfer.
    const point:XYZ=hit?.point ?? new T.Vector3(uv[0]*2-1,1-uv[1]*2,1).unproject(camera).toArray()
    const normal:XYZ=hit ? new T.Vector3(frame.normal[i],frame.normal[i+1],frame.normal[i+2])
      .multiplyScalar(2/255).subScalar(1).transformDirection(worldMatrix).toArray() : [0,0,0]
    return {point,normal,role,objectId:hit?.id ?? undefined,uv,
      rgb:[color[i]/255,color[i+1]/255,color[i+2]/255],baselineLuma:luma(color,i)}
  }
  const receivers=chosen.pixels.map(p=>probe(p,'target'))
  const probes=receivers.concat([...rim.pixels,...far.pixels].map(p=>probe(p,'outside')),
    [...explicit.pixels,...highlights.pixels].map(p=>probe(p,'protected')))
  const space=opticalSpace(scene)
  const placedLights=scene.parts.flatMap(({node,root})=>{
    if (node.body.kind!=='light' || !root.visible) return []
    const light=root.children.find(c=>c instanceof T.PointLight || c instanceof T.SpotLight)
    // Legacy spotlights may carry Three's factory offset inside the native
    // assembly. Measure their actual emitter and preserve their saved pose.
    return light ? [{...node,position:light.getWorldPosition(new T.Vector3()).toArray()}] : []
  })
  const subjects=new Set(receivers.map(p=>p.objectId).filter(Boolean))
  // Brush rays protect the touched area. Additional silhouette rays avoid a
  // foreground tripod covering a different part of the same visible object.
  // Use them only for mounting, never to enlarge the illumination target.
  const silhouette=reservoir(96)
  const subjectKey=frame.keys.map(id=>!!id&&subjects.has(id))
  for (let p=0;p<target.length;p++)
    if (!target[p]&&subjectKey[unpack(frame.id,p*4)]) silhouette.add(p)
  const sightSamples=receivers.concat(silhouette.pixels.map(p=>probe(p,'outside')))
  const stations=[cameraRays(view,sightSamples.map(p=>p.point),guardVisibility(view,frame,color,protectedKeys)),
    ...otherSightlines(viewport,view,selection.reviewViews??scene.site.world.cameras.map(c=>c.view),
      receivers,subjects,id=>matches(protectIds,id))]
  const existing=placedLights.map(n=>{
    const record=mountRecord(n.note)
    return {position:record?n.position:scene.site.byId.get(n.id)!.position,source:n.name,
      kind:record?.kind==='stand'?'stand' as const:'surface' as const,normal:record?.normal,height:record?.height}
  })
  return {probes,...surveyMounts(space,receivers,view.eye,stations,existing),visible:space.visible,
    placedLights,reviewedStations:stations.length}
}
