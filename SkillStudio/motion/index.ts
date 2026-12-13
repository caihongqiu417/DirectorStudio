import * as THREE from 'three'
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js'
import { enhancedMotion } from '../contrib/performance/index.js'
import { launchReaction } from './launch.js'
import { bindDrive } from './drive.js'
import type {Skill} from '../sdk/model.js'
import { owlActor } from './owl'
import { clearHands, motionPlayer, type MotionWindow } from './import'
export {loadMotion, type MotionClip, type MotionPack, type MotionWindow} from './import'

export type Anchor = 'left' | 'right' | 'center' | 'chest' | 'feet'
export interface Pose {
  time: number
  /** 挥击的展开幅度与重心发力分别调节，范围 0.4 到 1.8，省略时均为 1。 */
  amplitude?: number
  weight?: number
  /** 命中后由宿主采样。只读取本帧姿势偏移，时间映射由宿主负责。 */
  response?: import('./response.js').HitResponse
  melee?: NonNullable<Skill['melee']>
  footwork?: import('../sdk/performance.js').Footwork
  /** 自起飞经过的秒数、空中总时长（秒）与最高点（米）。根节点位移由宿主提供。 */
  launch?: {time:number;duration:number;height:number}
  pivot?: {angle:number;weight:number}
  action: 'cast' | 'gather' | 'leap' | 'sweep' | 'idle' | 'move' | 'hit' | 'frozen'
  duration: number
  release: number
  hand: 'left' | 'right' | 'center'
  power: number
  /** 平移由宿主负责。提供已走过的米数能让变速时的步幅跟上位置。 */
  distance?: number
  speed?: number
  travelMix?: number
  motion?: MotionWindow
  channel?: {count:number;interval:number}
  showFx?: boolean
}
export interface Actor {
  root: THREE.Group
  sample(p: Pose): void
  /** 仅用于两个接地姿势混合后，按最终鞋底重算可见模型的高度。 */
  reground?(): void
  point(name: Anchor): THREE.Vector3
  dispose(): void
}

const styles = [
  {id:'astral', name:'流光行者', scale:1},
  {id:'ember', name:'赤岩旅人', scale:1},
  {id:'mage', name:'星帽术士', scale:0.79},
  {id:'knight', name:'金盔骑士', scale:0.91},
  {id:'rogue', name:'兜帽游侠', scale:0.75},
  {id:'ranger', name:'林地巡守', scale:1},
]
export const humanoidChoices = styles.map(({id, name}) => ({id, name}))
export const actorChoices = [...humanoidChoices,{id:'owl',name:'曦羽灵枭'}]

const clamp = THREE.MathUtils.clamp
const smooth = (t: number) => THREE.MathUtils.smoothstep(t, 0, 1)
function channelPhase(p:Pose) {
  const c=p.channel
  if(!c||c.interval<=0||c.count<=1||p.time<=p.release||p.motion||
     (p.action!=='cast'&&p.action!=='gather')) return p
  const elapsed=p.time-p.release
  const length=(c.count-1)*c.interval
  if (elapsed>=length) return {...p,time:p.time-length}
  // 连发时每次出手都回到发力峰值，两发间上臂有轻微回弹。末发之后再完整收势。
  const pulse=Math.sin(Math.PI*elapsed/c.interval)**2
  const recoil=Math.min(c.interval*.38,(p.duration-p.release)*.14,.09)
  return {...p,time:p.release+pulse*recoil}
}
const swap = (s: string) => s.endsWith('_r') ? s.slice(0,-2)+'_l' : s.endsWith('_l') ? s.slice(0,-2)+'_r' : s

/** 对齐原片里手臂伸出、横扫或腾空的时刻。时间线拖回任意秒无需从头模拟。 */
function cue(p: Pose, scale: number) {
  const end = Math.max(p.duration, .002)
  const r = clamp(p.release, .001, end-.001)
  const t = clamp(p.time, 0, end)
  const u = t / r
  const v = (t-r) / (end-r)
  const strength = clamp(p.power, .5, 1.5)
  const weight = smooth(t/Math.min(.09, r*.45)) * smooth((end-t)/Math.min(.14, (end-r)*.6))
  const frame = (releaseFrame: number, lastFrame: number) =>
    t <= r ? releaseFrame*u : releaseFrame + (lastFrame-releaseFrame)*v
  let clip = 'Idle', at = 0, mix = weight, lift = 0
  let grounded = true
  switch (p.action) {
    case 'idle':
      mix = 0
      break
    case 'move': {
      const run = Math.abs(p.speed ?? 1.1) > 1.6
      clip = run ? 'Running_A' : 'Walking_A'
      const period = run ? .8 : 32/30
      const distance = p.distance ?? (p.speed==null ? undefined : Math.abs(p.speed)*p.time)
      const cycles = distance == null ? p.time/period : distance/((run ? 2.54 : .86)*scale)
      at = THREE.MathUtils.euclideanModulo(cycles, 1)*period
      mix = p.travelMix??1
      grounded = !run||mix<1
      break
    }
    case 'hit':
      clip = 'Hit_B'
      at = 26/30*t/end
      mix = smooth((end-t)/(.16*end))*Math.min(1, .38 + strength*.56)
      break
    case 'frozen':
      clip = 'Hit_B'
      at = Math.min(.14,t)
      mix = .84 * smooth(t/.045) * smooth((end-t)/Math.min(.14,end*.25))
      break
    case 'leap': {
      clip = 'Jump_Full_Short'
      const f = frame(14,35)
      at = f/30
      const air = clamp((f-8)/13,0,1)
      grounded = air === 0 || air === 1
      // 原片有屈膝和落地压缩，飞行段额外加一条有重力的根轨迹。
      const flight = 6/14*r + 7/21*(end-r)
      lift = 4*air*(1-air)*clamp(9.81*flight*flight/8, .16, .85)*strength
      break
    }
    case 'sweep':
      clip = '1H_Melee_Attack_Slice_Horizontal'
      at = frame(7,32)/30
      break
    case 'gather':
      clip = 'Spellcast_Raise'
      at = frame(21,63)/30
      break
    case 'cast':
      clip = r > .92 ? 'Spellcast_Long' : 'Spellcast_Shoot'
      at = (clip === 'Spellcast_Long' ? frame(47,76) : frame(8,28))/30
      break
  }
  return {clip, at, mix, grounded, lift, strength, u, v}
}

export interface Joint {
  bone: THREE.Object3D
  tracks: Map<string, {position?:THREE.Interpolant; quaternion?:THREE.Interpolant; scale?:THREE.Interpolant}>
}

/** GLB 内只含线性位移/缩放和最短弧四元数轨。直接采样，避免逐次 seek 累加混合权重。 */
function bind(model: THREE.Group, clips: THREE.AnimationClip[]) {
  const joints = new Map<string, Joint>()
  for (const clip of clips) {
    for (const track of clip.tracks) {
      const [name, field] = track.name.split('.')
      if (field !== 'position' && field !== 'quaternion' && field !== 'scale') continue
      const bone = model.getObjectByName(name)
      if (!bone) throw new Error('动作轨缺少骨骼 '+name)
      let joint = joints.get(name)
      if (!joint) {
        joint = {bone, tracks:new Map()}
        joints.set(name,joint)
      }
      const data = joint.tracks.get(clip.name) ?? {}
      const Interpolator = field === 'quaternion' ? THREE.QuaternionLinearInterpolant : THREE.LinearInterpolant
      data[field] = new Interpolator(track.times, track.values, track.getValueSize())
      joint.tracks.set(clip.name,data)
    }
  }
  return joints
}

/** 从最终蒙皮的鞋底顶点求支撑面。左右脚都采样，保留真实腾空。 */
function shoeSamples(model: THREE.Group) {
  const shoes: {mesh: THREE.SkinnedMesh, indices: number[]}[] = []
  model.traverse(o => {
    if (!(o instanceof THREE.SkinnedMesh) || !(/_Leg(Left|Right)$|_Feet$/.test(o.name))) return
    const positions = o.geometry.getAttribute('position')
    const indices: number[] = []
    const seen = new Set<string>()
    for (let i=0;i<positions.count;i++) {
      if (positions.getY(i) > .155) continue
      const key = [positions.getX(i),positions.getY(i),positions.getZ(i)].join(',')
      if (!seen.has(key)) indices.push(i)
      seen.add(key)
    }
    shoes.push({mesh:o,indices})
  })
  const v = new THREE.Vector3()
  return (side?:string) => {
    let y = Infinity
    for (const {mesh, indices} of shoes) {
      if (side && !mesh.name.endsWith(side)) continue
      for (const i of indices) y = Math.min(y, mesh.getVertexPosition(i,v).applyMatrix4(mesh.matrixWorld).y)
    }
    return y
  }
}

// 短腿角色迈步时，厚鞋尖有时会低于另一只脚的鞋底。两段骨骼重解摆动腿，
// 保留踝部朝向和原膝弯方向，避免用整个人物的抬高来补偿鞋尖。
function liftAnkle(ankle: THREE.Object3D, height: number) {
  const knee=ankle.parent!, hip=knee.parent!
  const a=hip.getWorldPosition(new THREE.Vector3())
  const b=knee.getWorldPosition(new THREE.Vector3())
  const c=ankle.getWorldPosition(new THREE.Vector3())
  const footQ=ankle.getWorldQuaternion(new THREE.Quaternion())
  const thigh=a.distanceTo(b), shin=b.distanceTo(c)
  const target=c.clone().setY(c.y+height)
  const axis=target.clone().sub(a)
  const d=clamp(axis.length(),Math.abs(thigh-shin)+.0001,thigh+shin-.0001)
  axis.normalize()
  const along=(d*d+thigh*thigh-shin*shin)/(2*d)
  const bend=b.clone().sub(a).projectOnPlane(axis)
  if (bend.lengthSq()<1e-8) return
  const joint=a.clone().addScaledVector(axis,along)
    .addScaledVector(bend.normalize(),Math.sqrt(Math.max(0,thigh*thigh-along*along)))
  function aim(parent:THREE.Object3D, child:THREE.Object3D, goal:THREE.Vector3) {
    const origin=parent.getWorldPosition(new THREE.Vector3())
    const from=child.getWorldPosition(new THREE.Vector3()).sub(origin).normalize()
    const to=goal.clone().sub(origin).normalize()
    const delta=new THREE.Quaternion().setFromUnitVectors(from,to)
    const q=parent.getWorldQuaternion(new THREE.Quaternion()).premultiply(delta)
    parent.quaternion.copy(parent.parent!.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(q))
  }
  aim(hip,knee,joint)
  aim(knee,ankle,target)
  ankle.quaternion.copy(knee.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(footQ))
  hip.updateMatrixWorld(true)
}

export function rigActor(style: string, gltf: Pick<GLTF,'scene'|'animations'>): Actor {
  const root = new THREE.Group()
  const model = gltf.scene
  const scale = (styles.find(s => s.id === style) ?? styles[0]).scale
  root.name = style
  root.add(model)
  model.scale.setScalar(scale)
  const joints = bind(model,gltf.animations)
  const bone = (name:string) => joints.get(name)!.bone
  const shoes = shoeSamples(model)
  const materials = new Set<THREE.MeshStandardMaterial>()
  const geometries = new Set<THREE.BufferGeometry>()
  const skeletons = new Set<THREE.Skeleton>()
  model.traverse(n => {
    if (!(n instanceof THREE.Mesh)) return
    n.castShadow = n.receiveShadow = true
    n.frustumCulled = false
    geometries.add(n.geometry)
    for (const m of Array.isArray(n.material) ? n.material : [n.material]) {
      if (m instanceof THREE.MeshStandardMaterial) {
        m.roughness = .69
        materials.add(m)
      }
    }
    if (n instanceof THREE.SkinnedMesh) skeletons.add(n.skeleton)
  })
  const q = new THREE.Quaternion()
  const v = new THREE.Vector3()
  const chestTilt = new THREE.Quaternion()
  const armTurn = new THREE.Quaternion()
  const cape = model.getObjectsByProperty('isMesh',true).find(n=>n.name.endsWith('_Cape'))
  const capeRotation = new THREE.Euler(0,0,0,'YXZ')
  const capeParent = new THREE.Quaternion()
  const origin = new THREE.Vector3()
  const idle = {action:'idle', time:0, release:.5, duration:1, hand:'right', power:1} as const
  function kaykitPose(p: Pose) {
    const c = cue(p, scale)
    const casting = p.action==='cast' || p.action==='gather' || p.action==='leap' || p.action==='sweep'
    const both = p.hand==='center' && casting
    const idleTime = THREE.MathUtils.euclideanModulo(p.action==='frozen' ? c.at : p.time,32/30)
    const pinned = casting && p.action!=='leap'
    for (const [name, joint] of joints) {
      const node = joint.bone
      const arm = /^(upperarm|lowerarm|wrist|hand|handslot)_/.test(name)
      const leg = /^(upperleg|lowerleg|foot|toes)_/.test(name)
      const mirror = casting && (both ? arm && name.endsWith('_l') : p.hand==='left')
      const ref = joint.tracks.get('Idle')!
      const src = (mirror ? joints.get(swap(name))! : joint).tracks
      const airborneArm = p.action==='leap' && arm && (both || name.endsWith(p.hand==='left'?'_l':'_r'))
      const motion = src.get(airborneArm ? 'Spellcast_Shoot' : c.clip)!
      const at = airborneArm ? (c.u <= 1 ? 8*c.u : 8+20*c.v)/30 : c.at
      const w = pinned && (leg || name==='hips') ? 0 : c.mix
      if (ref.position) node.position.fromArray(ref.position.evaluate(idleTime))
      if (ref.quaternion) node.quaternion.fromArray(ref.quaternion.evaluate(idleTime))
      if (ref.scale) node.scale.fromArray(ref.scale.evaluate(idleTime))
      if (!w) continue
      if (motion.position) {
        v.fromArray(motion.position.evaluate(at))
        if (mirror) v.x *= -1
        node.position.lerp(v,w)
      }
      if (motion.quaternion) {
        q.fromArray(motion.quaternion.evaluate(at))
        if (mirror) q.set(q.x,-q.y,-q.z,q.w)
        node.quaternion.slerp(q,w)
      }
      if (motion.scale) node.scale.lerp(v.fromArray(motion.scale.evaluate(at)),w)
    }
    if (pinned) {
      // 静止施法时把髋部转向传给脊柱，保留源片的重心跟进，避免脚底横滑。
      const hips = bone('hips')
      const pelvis = joints.get('hips')!.tracks.get(c.clip)!
      if (pelvis.quaternion) {
        q.fromArray(pelvis.quaternion.evaluate(c.at))
        if (p.hand==='left') q.set(q.x,-q.y,-q.z,q.w)
        chestTilt.copy(hips.quaternion).slerp(q,c.mix)
        bone('spine').quaternion.premultiply(q.copy(hips.quaternion).invert().multiply(chestTilt))
      }
    }
    if (casting) {
      const follow = smooth(c.u/.83) * (1-smooth(c.v/.86)) * (.92+.08*c.strength)
      // 单手动作换到双掌时，内收肩关节，使两手环抱同一团光。
      if (both) {
        const chest = bone('chest')
        chest.rotation.y *= 1 - c.mix
        chest.rotation.z *= 1 - c.mix
        const spine = bone('spine')
        spine.rotation.y *= 1 - c.mix
        spine.rotation.z *= 1 - c.mix
      }
      if (p.action!=='sweep' || both) for (const side of ['l','r']) {
        if (!both && side!==p.hand[0]) continue
        const turn = (side==='l'?-1:1)*(both ? p.action==='sweep' ? .88 : .43 : .16)
        const tilt = p.action==='gather' ? .06 : -.38
        armTurn.setFromEuler(new THREE.Euler(tilt*follow,turn*follow,0,'YXZ'))
        bone('upperarm_'+side).quaternion.premultiply(armTurn)
      }
    }
    if (cape?.parent) {
      // 原披风是刚性胸部挂件。肩部保留绑定点，下摆限制向前翻折，给腰带和后脚留出净空。
      cape.parent.getWorldQuaternion(capeParent)
      model.getWorldQuaternion(q).invert().multiply(capeParent)
      capeRotation.setFromQuaternion(q)
      const flare=p.action==='move' ? .56 : p.action==='leap' ? .19+.24*c.mix : .19
      capeRotation.x=clamp(capeRotation.x+.16,flare,.86)
      capeRotation.z*=.4
      capeRotation.y*=.72
      cape.quaternion.copy(q.invert()).multiply(armTurn.setFromEuler(capeRotation))
    }
    return {...c,walkFrame:c.clip==='Walking_A'?c.at*30:undefined}
  }
  const standard=['ranger','astral','ember'].includes(style)
  const evaluate = standard ? enhancedMotion(model,joints) : kaykitPose
  const drive = bindDrive(model)
  const launched=standard?launchReaction(model):undefined
  const playMotion = motionPlayer(model)
  function reground(airborne=0) {
    const floor = origin.setFromMatrixPosition(root.matrixWorld).y
    const low = shoes()
    if (Number.isFinite(low)) model.position.y += (floor-low)/root.getWorldScale(v).y+airborne
    model.updateMatrixWorld(true)
    return floor
  }
  function sample(input: Pose) {
    const p = channelPhase(input)
    model.position.set(0,0,0)
    const c = evaluate(p.motion ? {...p,action:'idle',time:0} : p)
    const airborne=p.motion?playMotion(p.motion,p.time):0
    // 发力幅度作用于承载双肩的脊柱。起势先后收，离手后才达到前倾峰值。
    // 两脚仍由原有支撑轨约束，掌心和胸口都从最终姿态重新取样。
    if (['cast','gather','sweep','leap'].includes(p.action) && p.power!==1 && !(standard&&p.melee&&p.action==='sweep')) {
      const t=p.time/Math.max(.001,p.release)
      const recovery=(p.time-p.release)/Math.max(.001,p.duration-p.release)
      const push=smooth((t-.58)/.42)*(1-smooth((recovery-.08)/.78))
      const preload=smooth(t/.48)*(1-smooth((t-.55)/.35))
      const weight=(clamp(p.power,.5,1.5)-1)*(push-.57*preload)
      const spine=bone(standard?'spine_02':'spine')
      spine.rotateX(.3*weight)
      if(p.hand!=='center')spine.rotateY((p.hand==='left'?-1:1)*.17*weight)
    }
    drive(p)
    for (const m of materials) {
      m.emissive.setHex(0x67d8ff)
      m.emissiveIntensity = p.action==='frozen' && p.showFx!==false ? c.mix*.5 : 0
    }
    model.position.y = c.lift
    root.updateWorldMatrix(true,false)
    model.updateMatrixWorld(true)
    if (c.grounded) {
      if ('walkFrame' in c && typeof c.walkFrame==='number') {
        const left=c.walkFrame<16, frame=c.walkFrame%16
        const weight=smooth(frame/3)*smooth((16-frame)/3)
        const gap=shoes(left?'Right':'Left')-shoes(left?'Left':'Right')
        if (gap<.018) liftAnkle(bone(left?'foot_r':'foot_l'),(.018-gap)*weight)
      }
      const floor = reground(airborne)
      if (p.motion) clearHands(model,floor)
    }
    if (p.launch&&launched&&!p.motion&&(p.action==='hit'||p.action==='idle')) {
      if(launched(p.launch))reground()
    }
  }
  function point(name: Anchor): THREE.Vector3 {
    if (name==='center') return point('left').lerp(point('right'),.5)
    if (name==='feet') return model.getWorldPosition(new THREE.Vector3())
    if (standard) {
      if (name==='chest') return bone('spine_03').localToWorld(new THREE.Vector3(0,.094,.025))
      const side = name==='left'?'_l':'_r'
      return bone('hand'+side).getWorldPosition(new THREE.Vector3())
        .lerp(bone('middle_01'+side).getWorldPosition(new THREE.Vector3()),.79)
    }
    if (name==='chest') return bone('chest').localToWorld(new THREE.Vector3(0,.09,.02))
    return bone(name==='left'?'handslot_l':'handslot_r').getWorldPosition(new THREE.Vector3())
  }
  sample(idle)
  return {
    root, sample, point, reground,
    dispose() {
      root.removeFromParent()
      geometries.forEach(g => g.dispose())
      skeletons.forEach(s => s.dispose())
      materials.forEach(m => {
        for (const tex of new Set([m.map,m.roughnessMap,m.metalnessMap,m.normalMap])) {
          tex?.dispose()
          if (typeof ImageBitmap!=='undefined' && tex?.image instanceof ImageBitmap) tex.image.close()
        }
        m.dispose()
      })
    }
  }
}

export async function loadActor(style: string): Promise<Actor> {
  if(style==='owl'){
    const actor=owlActor()
    return {...actor,sample:p=>actor.sample(channelPhase(p))}
  }
  const selected = styles.find(s => s.id===style) ?? styles[0]
  const gltf = await new GLTFLoader().loadAsync('./actors/'+selected.id+'.glb')
  return rigActor(selected.id, gltf)
}
