import * as T from 'three'
import {BVHLoader} from 'three/addons/loaders/BVHLoader.js'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {retarget} from 'three/addons/utils/SkeletonUtils.js'
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js'

export interface MotionClip {name:string; duration:number; joints:number}
export interface MotionPack {clips:MotionClip[]}
export interface MotionWindow {clip:MotionClip; start:number; end:number; speed:number}

type Nodes=Map<string,T.Object3D>
interface Rest {
  nodes:Nodes
  q:Map<string,T.Quaternion>
  pos:Map<string,T.Vector3>
  axes:T.Quaternion
  legLength:number
}
interface Source {
  rest:Rest
  sample:(time:number)=>void
}
// 导入后的片段是预览句柄。工程仅保存原文件和选择的剪辑序号，不序列化 Three 场景。
const sources=new WeakMap<MotionClip,Source>()

/** For flying creatures keep only shoulder-to-wrist directions. Bone lengths,
 * lower-body motion and root displacement stay with the creature's own rig. */
export function armDirections(window:MotionWindow,time:number) {
  const {clip,start,end,speed}=window
  const src=sources.get(clip)
  if(!src)throw Error('动作附件尚未加载。')
  if(!(Number.isFinite(speed)&&speed>0&&start>=0&&end>start&&end<=clip.duration+.0001))
    throw Error('请检查动作裁剪区间和播放速度。')
  const duration=(end-start)/speed
  const weight=T.MathUtils.smoothstep(time,0,Math.min(.1,duration*.18))*
    (1-T.MathUtils.smoothstep(time,duration,duration+.12))
  if(!weight)return
  src.sample(Math.min(end,start+time*speed))
  const {nodes,axes}=src.rest
  const dir=(side:string)=>{
    const hand=nodes.get('hand_'+side)??nodes.get('lowerarm_'+side)!
    return hand.getWorldPosition(new T.Vector3())
      .sub(nodes.get('upperarm_'+side)!.getWorldPosition(new T.Vector3()))
      .applyQuaternion(axes).normalize()
  }
  return {left:dir('l'),right:dir('r'),weight}
}
const fixed:Record<string,string>={
  hips:'hips',hip:'hips',pelvis:'hips',hipjoint:'hips',lowerback:'spine',
  spine:'spine',spine01:'spine',abdomen:'spine',spine1:'mid',spine02:'mid',
  spine2:'chest',spine3:'chest',spine03:'chest',chest:'chest',upperchest:'chest',
  neck:'neck',neck01:'neck',head:'head',
}
const bilateral:Record<string,string>={
  collar:'clavicle',clavicle:'clavicle',shoulder:'clavicle',
  shldr:'upperarm',arm:'upperarm',upperarm:'upperarm',forearm:'lowerarm',lowerarm:'lowerarm',
  wrist:'wrist',hand:'hand',upleg:'thigh',upperleg:'thigh',thigh:'thigh',femur:'thigh',
  leg:'calf',lowerleg:'calf',shin:'calf',calf:'calf',knee:'calf',ankle:'foot',foot:'foot',
  toes:'toe',toe:'toe',toebase:'toe',ball:'toe',
}
function semantic(name:string) {
  const raw=name.toLowerCase().replace(/[^a-z0-9]/g,'').replace(/^(mixamorig\d*|bip0*1|def|armature)/,'')
  if (Object.hasOwn(fixed,raw)) return fixed[raw]
  for(const side of ['left','right','l','r']) {
    let stem=raw.endsWith(side)?raw.slice(0,-side.length):raw.startsWith(side)?raw.slice(side.length):''
    if(raw.startsWith(side)&&Object.hasOwn(bilateral,raw.slice(side.length)))stem=raw.slice(side.length)
    if(!stem) continue
    if (Object.hasOwn(bilateral,stem)) return bilateral[stem]+'_'+side[0]
    stem=stem.replace(/^hand/,'').replace(/^(thumb|index|middle|ring|pinky)0?([123])$/,'$1_$2')
    if(/^(thumb|index|middle|ring|pinky)_[123]$/.test(stem))return stem+'_'+side[0]
  }
}

function describe(root:T.Object3D):Rest {
  root.updateMatrixWorld(true)
  const nodes:Nodes=new Map()
  root.traverse(n=>{
    const key=semantic(n.name)
    if(key&&!nodes.has(key)) nodes.set(key,n)
  })
  if(!nodes.has('chest')&&nodes.has('mid')) {nodes.set('chest',nodes.get('mid')!);nodes.delete('mid')}
  for(const s of ['l','r']){
    if(!nodes.has('hand_'+s)&&nodes.has('wrist_'+s)){
      nodes.set('hand_'+s,nodes.get('wrist_'+s)!)
      nodes.delete('wrist_'+s)
    }
  }
  const pos=new Map<string,T.Vector3>()
  const q=new Map<string,T.Quaternion>()
  for(const [key,n] of nodes) {
    pos.set(key,n.getWorldPosition(new T.Vector3()))
    q.set(key,n.getWorldQuaternion(new T.Quaternion()))
  }
  if(!nodes.has('hips')||!nodes.has('upperarm_l')||!nodes.has('upperarm_r')||
      !nodes.has('lowerarm_l')||!nodes.has('lowerarm_r')) {
    throw Error('无法识别人形骨架。需要骨盆、左右上臂和前臂，支持 Mixamo、常见 BVH 及工作台骨名。')
  }
  const left=pos.get('upperarm_l')!, right=pos.get('upperarm_r')!
  const x=left.clone().sub(right).normalize()
  const y=left.clone().lerp(right,.5).sub(pos.get('hips')!).projectOnPlane(x).normalize()
  const z=x.clone().cross(y)
  if(!(z.lengthSq()>.95)) throw Error('骨骼缺少有效的参考姿势，请导出含静止姿势的动画。')
  const axes=new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(x,y,z)).invert()
  for(const p of pos.values())p.applyQuaternion(axes)
  for(const r of q.values())r.premultiply(axes)
  const legLength=pos.get('foot_l')?.distanceTo(pos.get('thigh_l')??pos.get('hips')!)??0
  return {nodes,pos,q,axes,legLength}
}

/** 只加载节点和动画。不请求外部资源，不把角色网格、贴图、相机导入工作台。 */
async function glb(data:ArrayBuffer) {
  const v=new DataView(data)
  const get=(offset:number)=>v.getUint32(offset,true)
  if(data.byteLength<28||get(0)!==0x46546c67||get(4)!==2||get(8)!==data.byteLength||
    get(16)!==0x4e4f534a||20+get(12)>data.byteLength) throw Error('请选择完整的 glTF 2.0 二进制文件。')
  const end=20+get(12)
  const doc=JSON.parse(new TextDecoder().decode(new Uint8Array(data,20,get(12))))
  if(!doc.animations?.length||!doc.nodes?.length) throw Error('GLB 中没有可用的骨骼动画。')
  if(doc.buffers?.some((buffer:{uri?:string})=>buffer.uri!=null))throw Error('请将动画数据内嵌到单个 GLB 中。')
  const expanded=doc.buffers?.reduce((n:number,b:{byteLength:number})=>n+b.byteLength,0)??0
  if(!Number.isSafeInteger(expanded)||expanded>256*1024*1024)throw Error('解压后的动作过大，请仅导出骨骼动画。')
  if(doc.nodes.length>4096) throw Error('骨架节点过多，请仅导出要用的角色和动作。')
  for(const n of doc.nodes){
    delete n.mesh
    delete n.skin
    delete n.camera
    delete n.extensions
    delete n.weights
  }
  for(const a of doc.animations){
    a.channels=a.channels.filter((ch:{target:{path:string}})=>['translation','rotation'].includes(ch.target.path))
  }
  doc.animations=doc.animations.filter((a:{channels:unknown[]})=>a.channels.length)
  for(const k of ['images','textures','materials','cameras','meshes','skins','extensions'])delete doc[k]
  for(const k of ['extensionsUsed','extensionsRequired'])if(doc[k])doc[k]=doc[k].filter((x:string)=>x==='EXT_meshopt_compression')
  const header=new TextEncoder().encode(JSON.stringify(doc))
  const padded=4*Math.ceil(header.length/4)
  const bytes=new Uint8Array(20+padded+data.byteLength-end)
  bytes.set(new Uint8Array(data,0,20))
  const out=new DataView(bytes.buffer)
  out.setUint32(8,bytes.byteLength,true)
  out.setUint32(12,padded,true)
  bytes.fill(32,20,20+padded)
  bytes.set(header,20)
  bytes.set(new Uint8Array(data,end),20+padded)
  const parsed=await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(bytes.buffer,'')
  return {root:parsed.scene,clips:parsed.animations}
}

function bvh(data:ArrayBuffer){
  const text=new TextDecoder().decode(data).trim()
    .replace(/\b(ROOT|JOINT)\s+([^\s{]+)/gi,(_,kind,name)=>kind+' '+T.PropertyBinding.sanitizeNodeName(name))
    .replace(/([{}])/g,'\n$1\n')
    .replace(/Frames\s*:\s*/i,'Frames: ').replace(/Frame\s+Time\s*:\s*/i,'Frame Time: ')
  const count=Number(text.match(/Frames: (\d+)/i)?.[1])
  const seconds=Number(text.match(/Frame Time: (\S+)/i)?.[1])
  const joints=text.match(/\b(?:ROOT|JOINT)\b/gi)?.length??0
  if(!text.startsWith('HIERARCHY')||!Number.isInteger(count)||count<2||!(seconds>0)||
     !Number.isFinite(seconds)||joints<1||joints>512||count*joints>1200000) {
    throw Error('BVH 需要有效骨架、帧数和采样间隔。长片请先裁剪。')
  }
  const parsed=new BVHLoader().parse(text)
  const root=new T.Group()
  root.add(parsed.skeleton.bones[0])
  return {root,clips:[parsed.clip]}
}

export async function loadMotion(filename:string,data:ArrayBuffer):Promise<MotionPack>{
  if(!/\.(glb|bvh)$/i.test(filename)) throw Error('请选择带骨骼动画的 GLB 或 BVH 文件。')
  if(!data.byteLength||data.byteLength>64*1024*1024) throw Error('请选择非空且不超过 64 MB 的动作文件。')
  const isBvh=/\.bvh$/i.test(filename)
  let parsed
  try { parsed=isBvh?bvh(data):await glb(data) }
  catch(err) {
    if(err instanceof Error&&/[\u4e00-\u9fff]/.test(err.message))throw err
    throw Error('动作解析失败，请检查文件是否完整、骨架和关键帧是否有效。')
  }
  const {root}=parsed
  const rest=describe(root)
  const mixer=new T.AnimationMixer(root)
  const clips:MotionClip[]=[]
  let current:T.AnimationAction|undefined
  for(const source of parsed.clips) {
    if(!Number.isFinite(source.duration)||source.duration<=0||!source.tracks.some(t=>
      t.name.endsWith('.quaternion')&&semantic(t.name.slice(0,-11)))) continue
    if(source.tracks.some(t=>!t.times.every(Number.isFinite)||!t.values.every(Number.isFinite)))
      throw Error('动作的关键帧中有无效数字。')
    const clip={name:isBvh?filename.replace(/\.bvh$/i,''):source.name||'动作 '+(clips.length+1),
      duration:source.duration,joints:rest.nodes.size}
    const action=mixer.clipAction(source)
    action.setLoop(T.LoopOnce,1)
    action.clampWhenFinished=true
    sources.set(clip,{rest,sample(time:number){
      if(current!==action) {
        current?.stop()
        current=action.reset().play()
        current.paused=true
      }
      action.time=T.MathUtils.clamp(time,0,source.duration)
      mixer.update(0)
      root.updateMatrixWorld(true)
    }})
    clips.push(clip)
  }
  if(!clips.length)throw Error('没有可播放的人形动画，请导出至少两帧的骨骼旋转。')
  return {clips}
}

// 骨架 A/T 姿势的肩肘和腿朝向可能不同，先对齐骨段，再用 Three 的
// SkeletonUtils.retarget 把世界旋转转回目标骨架各自的父空间。
const next:Record<string,string>={upperarm:'lowerarm',lowerarm:'hand',thigh:'calf',calf:'foot',foot:'toe'}
function direction(r:Rest,key:string) {
  const [part,side]=key.split('_')
  const child=r.pos.get(next[part]+'_'+side)
  if(child&&r.pos.has(key))return child.clone().sub(r.pos.get(key)!).normalize()
}
function mapping(model:T.Group,target:Rest,src:Source) {
  const source=src.rest
  const pairs:{node:T.Object3D;dest:T.Bone;input:T.Object3D;world:T.Bone;offset:T.Quaternion}[]=[]
  const hierarchy=new Map<T.Object3D,T.Bone>()
  const names:Record<string,string>={}
  const legs=source.legLength>1e-6&&['thigh_l','thigh_r','foot_l','foot_r','calf_l','calf_r'].every(k=>source.nodes.has(k))
  for(const [key,node] of target.nodes) {
    const input=source.nodes.get(key)
    if(!input||(!legs&&/^(hips|calf|thigh|foot|toe)/.test(key)))continue
    const dest=new T.Bone(),world=new T.Bone()
    const parent=hierarchy.get(node.parent!)
    if (parent) parent.add(dest)
    dest.name=world.name=names[key]=key
    hierarchy.set(node,dest)
    const axis=key.startsWith('hand_')?key.replace('hand_','lowerarm_'):key
    const a=direction(source,axis), b=direction(target,axis)
    const offset=source.q.get(key)!.clone().invert()
    if(a&&b) offset.multiply(new T.Quaternion().setFromUnitVectors(b,a))
    offset.multiply(target.q.get(key)!)
    pairs.push({node,dest,input,world,offset})
  }
  const from=new T.Skeleton(pairs.map(x=>x.world))
  const to=new T.Skeleton(pairs.map(x=>x.dest))
  const retargetOptions={names,hip:'__in_place',useTargetMatrix:true}
  const q=new T.Quaternion(), qParent=new T.Quaternion(), resolveWorld=new T.Quaternion()
  const correction=target.axes.clone().invert()
  const matrix=new T.Matrix4()
  return (weight:number)=>{
    model.getWorldQuaternion(resolveWorld).multiply(correction)
    for(const {input,world,offset} of pairs){
      world.quaternion.setFromRotationMatrix(matrix.extractRotation(input.matrixWorld))
        .premultiply(source.axes).multiply(offset)
    }
    retarget(to,from,retargetOptions)
    for(const {node,dest} of pairs){
      q.copy(dest.quaternion)
      if(!dest.parent && node.parent) {
        // 目标可能多一段脊柱或臂骨，补偿没有同名映射的父节点。
        node.parent.getWorldQuaternion(qParent)
        q.premultiply(resolveWorld).premultiply(qParent.invert())
      }
      node.quaternion.slerp(q,weight)
    }
  }
}

export function motionPlayer(model:T.Group) {
  const target=describe(model)
  const protectHead=makeHeadGuard(model,target)
  const bindings=new WeakMap<MotionClip,ReturnType<typeof mapping>>()
  let last:MotionClip|undefined,lastStart=-1,baseFloor=0
  const firstHip=new T.Vector3(),v=new T.Vector3(), delta=new T.Vector3()
  return (window:MotionWindow,time:number)=>{
    const {start,end,speed,clip}=window
    const src=sources.get(clip)
    if(!src) throw Error('动作附件尚未加载。')
    if(!(Number.isFinite(speed)&&speed>0&&start>=0&&end>start&&end<=clip.duration+.0001))
      throw Error('请检查动作裁剪区间和播放速度。')
    const length=(end-start)/speed
    const fade=Math.min(.1,length*.18)
    const weight=T.MathUtils.smoothstep(time,0,fade)*(1-T.MathUtils.smoothstep(time,length,length+.12))
    if(weight<=0)return 0
    if(!bindings.has(clip))bindings.set(clip,mapping(model,target,src))
    const {nodes,axes,legLength}=src.rest
    const position=(k:string,to:T.Vector3)=>to.setFromMatrixPosition(nodes.get(k)!.matrixWorld).applyQuaternion(axes)
    const floor=()=>Math.min(position('foot_l',v).y,position('foot_r',v).y)
    const hasLegs=legLength>1e-6&&nodes.has('foot_r')
    if(hasLegs&&(last!==clip||lastStart!==start)) {
      src.sample(start)
      position('hips',firstHip)
      baseFloor=floor()
      last=clip;lastStart=start
    }
    src.sample(Math.min(end,start+time*speed))
    bindings.get(clip)!(weight)
    protectHead?.()
    if(!hasLegs)return 0
    const scale=target.legLength/legLength
    position('hips',delta).sub(firstHip).multiplyScalar(scale*weight)
    model.position.x=delta.x
    model.position.z=delta.z
    const clearance=(floor()-baseFloor)*scale
    // 仅在骨盆抬升且双踝都离地时保留腾空，排除支撑足滚动的假上升。
    return Math.max(0,Math.min(delta.y,clearance*weight)-.025)
  }
}

/** Large-headed rigs can put an adult's high wrist inside the face. Fit a
 * sphere from the skinned head in its own rest frame, then turn the whole
 * arm out of the forbidden cone. This keeps the elbow bend and wrist twist. */
function makeHeadGuard(model:T.Group,target:Rest) {
  const head=target.nodes.get('head')
  if(!head)return
  const box=new T.Box3(), v=new T.Vector3()
  const local=new T.Matrix4().copy(head.matrixWorld).invert()
  model.traverse(mesh=>{
    if(!(mesh instanceof T.SkinnedMesh)||!/_Head(?:_|$)/i.test(mesh.name))return
    for(let i=0;i<mesh.geometry.attributes.position.count;i++){
      box.expandByPoint(mesh.getVertexPosition(i,v).applyMatrix4(mesh.matrixWorld).applyMatrix4(local))
    }
  })
  if(box.isEmpty())return
  const radius=(box.max.x-box.min.x)/2
  const upper=target.pos.get('upperarm_r')!,fore=target.pos.get('lowerarm_r')!,wrist=target.pos.get('hand_r')
  if(!wrist)return
  const scale=head.getWorldScale(v).x
  const reach=upper.distanceTo(fore)+fore.distanceTo(wrist)
  if(radius*scale<reach*.5)return
  const centerLocal=box.getCenter(new T.Vector3())
  centerLocal.y=radius*.82
  centerLocal.z=box.max.z-radius
  const arms=['l','r'].map(side=>({
    shoulder:target.nodes.get('upperarm_'+side)!,
    hand:target.nodes.get('hand_'+side)!,
    palm:model.getObjectByName('handslot_'+side)??model.getObjectByName('middle_01_'+side)
  }))
  const center=new T.Vector3(),toHead=new T.Vector3(),origin=new T.Vector3(),axis=new T.Vector3()
  const turn=new T.Quaternion(),parentInv=new T.Quaternion()
  return ()=>{
    model.updateMatrixWorld(true)
    head.localToWorld(center.copy(centerLocal))
    const minGap=radius*head.getWorldScale(v).x*1.20
    for(const {shoulder,hand,palm} of arms) {
      if(!hand||!shoulder.parent)continue
      shoulder.getWorldPosition(origin)
      const d=toHead.copy(center).sub(origin).length()
      toHead.normalize()
      shoulder.parent.getWorldQuaternion(parentInv).invert()
      for(const point of [hand,palm]){
        if(!point)continue
        point.getWorldPosition(v).sub(origin)
        const len=v.length()
        if(len*d<1e-7)continue
        const limit=T.MathUtils.clamp((d*d+len*len-minGap*minGap)/(2*d*len),-1,1)
        const angle=Math.acos(limit)-toHead.angleTo(v)
        if(angle<=0)continue
        axis.crossVectors(toHead,v)
        if(axis.lengthSq()<1e-8)continue
        axis.normalize().applyQuaternion(parentInv)
        turn.setFromAxisAngle(axis,Math.min(.92,angle))
        shoulder.quaternion.premultiply(turn)
        shoulder.updateMatrixWorld(true)
      }
    }
  }
}

/** 成人的深弓步用在短腿角色上时，按目标臂长调肩，保留手腕相对前臂的朝向。 */
export function clearHands(model:T.Group,floor:number) {
  const up=new T.Vector3(0,1,0)
  const from=new T.Vector3(), ray=new T.Vector3()
  for(const side of ['l','r']){
    const upper=model.getObjectByName('upperarm_'+side)
    const hand=model.getObjectByName('hand_'+side)
    const palm=model.getObjectByName('handslot_'+side)??model.getObjectByName('middle_01_'+side)
    if(!upper?.parent||!palm||!hand) continue
    const wrist=hand.getWorldPosition(from)
    const center=palm.getWorldPosition(ray)
    const height=floor+Math.min(.12,wrist.distanceTo(center))
    if(center.y>=height) continue
    upper.getWorldPosition(from)
    ray.sub(from)
    const len=Math.max(.001,ray.length())
    const target=Math.asin(T.MathUtils.clamp((height-from.y)/len,-1,1))
    const delta=target-Math.asin(T.MathUtils.clamp(ray.y/len,-1,1))
    const axis=ray.cross(up).normalize()
    if(axis.lengthSq()<.5) continue
    axis.applyQuaternion(upper.parent.getWorldQuaternion(new T.Quaternion()).invert())
    upper.quaternion.premultiply(new T.Quaternion().setFromAxisAngle(axis,delta))
    upper.updateMatrixWorld(true)
  }
}
