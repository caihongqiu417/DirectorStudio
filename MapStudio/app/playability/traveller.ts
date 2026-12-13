import {
  AnimationMixer, Box3, Group, Material, Mesh, SkinnedMesh, Texture, Vector3,
  type AnimationClip, type Skeleton,
} from 'three'
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import { traversalSchema, walk, walker, type Compiled, type Traversal, type XYZ } from '../../sdk/index.js'

export type WalkFrame = {
  feet: XYZ
  /** Radians from +Z toward +X. */
  yaw: number
  /** Actual horizontal displacement in metres during this tick. */
  moved: number
  status: 'walking' | 'arrived' | 'blocked'
}

/** A straight attempt and a detour both go through compiler.walk. Stop when
 * walk starts sliding sideways off the requested line. Keep its returned
 * contact position, including on all frames after the attempt ends. */
export function createWalkPlayback(site: Compiled, points: readonly XYZ[], rules: Traversal = {}, speed = 1.55) {
  if (!points.length || !points.every(p => p.every(Number.isFinite))) throw Error('请选择有效的起点和终点。')
  if (!Number.isFinite(speed) || speed <= 0) throw Error('步行速度必须大于零。')
  const cfg = traversalSchema.parse(rules)
  let feet: XYZ = [...points[0]]
  let next = 1
  const first = points.find(p => Math.hypot(p[0]-feet[0], p[2]-feet[2]) > 1e-7)
  let yaw = first ? Math.atan2(first[0]-feet[0], first[2]-feet[2]) : 0
  let status: WalkFrame['status'] = points.length > 1 ? 'walking' : 'arrived'
  const sample = (moved: number): WalkFrame => ({feet:[...feet], yaw, moved, status})

  function step(dtSeconds: number) {
    let moved = 0
    if (!Number.isFinite(dtSeconds) || dtSeconds < 0) throw Error('步行帧间隔必须为非负秒数。')
    let budget = speed * dtSeconds
    while (next < points.length && status === 'walking') {
      const goal = points[next]
      const dx = goal[0] - feet[0], dz = goal[2] - feet[2]
      const distance = Math.hypot(dx,dz)
      if (distance <= 1e-7) {
        if (Math.abs(feet[1]-goal[1]) > cfg.radius) status = 'blocked'
        else if (++next === points.length) status = 'arrived'
        continue
      }
      if (budget <= 1e-8) break
      yaw = Math.atan2(dx,dz)
      // Small spatial steps sample the same contact at both high and low FPS.
      const run = Math.min(budget, distance, cfg.radius, speed / 60)
      const sx = run * dx / distance, sz = run * dz / distance
      const actual = walk(site,feet,sx,sz,cfg.radius,cfg.step,cfg)
      moved += Math.hypot(actual[0]-feet[0],actual[2]-feet[2])
      if (Math.hypot(actual[0]-feet[0]-sx,actual[2]-feet[2]-sz) > 1e-7) status = 'blocked'
      feet = actual
      budget -= run
    }
    return sample(moved)
  }
  return { step, get state() { return sample(0) } }
}

type Template = {users:number, model:Promise<GLTF>}
let shared: Template | undefined

function acquire() {
  shared ??= {users:0, model:new GLTFLoader().loadAsync('/walk-actor.glb')}
  shared.users++
  return shared
}

function release(entry: Template) {
  if (--entry.users) return
  if (shared === entry) shared = undefined
  void entry.model.then(({scene}) => {
    const meshes = scene.getObjectsByProperty('isMesh',true) as Mesh[]
    const materials = new Set(meshes.flatMap(m => [m.material].flat()))
    const textures = new Set<Texture>()
    for (const material of materials as Set<Material>) {
      for (const channel of Object.values(material)) if (channel instanceof Texture) textures.add(channel)
      material.dispose()
    }
    const images = new Set<ImageBitmap>()
    for (const texture of textures) {
      if (typeof ImageBitmap !== 'undefined' && texture.image instanceof ImageBitmap) images.add(texture.image)
      texture.dispose()
    }
    for (const image of images) image.close()
    for (const geometry of new Set(meshes.map(m=>m.geometry))) geometry.dispose()
    for (const mesh of meshes) if (mesh instanceof SkinnedMesh) mesh.skeleton.dispose()
  },() => {})
}

function track(clips: AnimationClip[], name: string) {
  const clip = clips.find(c=>c.name === name)
  if (!clip) throw Error('人物资源缺少动作 '+name)
  return clip
}

/** Keep sole vertices from the lowest five percent of the rest pose. The
 * actual skinned vertices follow both feet, including the supporting foot. */
function soleHeight(meshes: SkinnedMesh[], bounds: Box3) {
  const vertex = new Vector3()
  const sole = bounds.min.y + (bounds.max.y - bounds.min.y) * .05
  const samples = meshes.map(mesh => {
    const indices: number[] = [], positions = mesh.geometry.getAttribute('position')
    const seen = new Set<string>()
    for (let i=0; i<positions.count; i++) {
      mesh.getVertexPosition(i,vertex).applyMatrix4(mesh.matrixWorld)
      if (vertex.y > sole) continue
      const key = vertex.toArray().join(',')
      if (seen.has(key)) continue
      seen.add(key)
      indices.push(i)
    }
    return {mesh,indices}
  }).filter(s=>s.indices.length)
  return () => {
    let low = Infinity
    for (const {mesh,indices} of samples) {
      for (const index of indices) low = Math.min(low,mesh.getVertexPosition(index,vertex).applyMatrix4(mesh.matrixWorld).y)
    }
    return low
  }
}

/** Load the workspace's CC0 Quaternius rig once per group of actors.
 * Each actor gets independent bones and a mixer. The host owns simulation
 * time and position, so turning the collision overlay on cannot restart it. */
export function makeTraveller(height: number = walker.height) {
  if (!Number.isFinite(height) || height <= 0) throw Error('人物身高必须大于零。')
  const root = new Group(), entry = acquire()
  root.name = '试走人物'
  const skeletons = new Set<Skeleton>()
  let disposed = false, mixer: AnimationMixer | undefined
  let update: ((moved:number,dt:number)=>void) | undefined
  let positioned = false
  const ready = entry.model.then(gltf => {
    if (disposed) return
    const model = clone(gltf.scene)
    model.updateMatrixWorld(true)
    const meshes = model.getObjectsByProperty('isSkinnedMesh',true) as SkinnedMesh[]
    for (const mesh of meshes) {
      skeletons.add(mesh.skeleton)
      mesh.castShadow = true
      mesh.frustumCulled = false
    }
    const bounds = new Box3().setFromObject(model,true)
    const scale = height/(bounds.max.y-bounds.min.y)
    const lowest = soleHeight(meshes,bounds)
    model.scale.setScalar(scale)
    root.add(model)
    mixer = new AnimationMixer(model)
    const idle = mixer.clipAction(track(gltf.animations,'Idle_Loop')).play()
    const gait = mixer.clipAction(track(gltf.animations,'Walk_Loop')).play()
    // Measured on this 40-frame source cycle in SkillStudio/tests/motion.test.ts.
    const stride = 1.375 * scale
    let blend = 0
    const strideDuration = gait.getClip().duration
    update = (moved,dt) => {
      blend += ((moved>0 ? 1 : 0)-blend) * (1-Math.exp(-dt/.07))
      idle.time = (idle.time+dt) % idle.getClip().duration
      gait.time = (gait.time+moved*strideDuration/stride) % strideDuration
      idle.setEffectiveWeight(1-blend)
      gait.setEffectiveWeight(blend)
      mixer!.update(0)
      model.position.y = 0
      root.updateWorldMatrix(true,false)
      // SkinnedMesh updates its inverse bind transform in updateMatrixWorld.
      // Use the current actor transform before querying deformed vertices.
      model.updateMatrixWorld(true)
      const low = lowest()
      if (Number.isFinite(low)) model.position.y += root.matrixWorld.elements[13]-low
      model.updateMatrixWorld(true)
    }
    update(0,0)
  })
  function pose(feet:XYZ,yaw:number,metresMoved:number,dt:number) {
    if (disposed) return
    root.position.fromArray(feet)
    const delta = Math.atan2(Math.sin(yaw-root.rotation.y),Math.cos(yaw-root.rotation.y))
    root.rotation.y += positioned ? delta*(1-Math.exp(-Math.max(0,dt)/.07)) : delta
    positioned = true
    update?.(Math.max(0,metresMoved),Math.max(0,dt))
  }
  function dispose() {
    if (disposed) return
    disposed = true
    mixer?.stopAllAction()
    for (const skeleton of skeletons) skeleton.dispose()
    root.removeFromParent()
    root.clear()
    release(entry)
  }
  return {root, ready, pose, dispose}
}
