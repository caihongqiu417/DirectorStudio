import { makeId, type Light, type Node, type Op, type World, type XYZ, type XZ } from '../../../sdk/index.js'

/** World metres, right-handed Y up. Surface normals point out from the receiver. */
export interface SurfaceProbe {
  point:XYZ
  normal:XYZ
  role:'target'|'outside'|'protected'
  objectId?:string
  uv?:XZ
  rgb?:XYZ
  /** Luminance of the linearized display pixel in [0,1], before editing. */
  baselineLuma?:number
}
export interface Mount {
  position:XYZ
  source:string
  kind?:'surface'|'stand'
  normal?:XYZ
  id?:string
  /** Largest fraction of subject sight lines covered by this fixture over the surveyed cameras. */
  sightOcclusion?:number
  /** Vertical distance from lamp head to supported foot in metres. */
  height?:number
}
/** Fits the SDK's note limit even for imported names with control characters.
 * A millimetre suffices for the supported base. */
export function mountNote(m:Mount):string {
  return JSON.stringify({type:'local-light/mount@1',kind:m.kind??'surface',
    height:m.height===undefined?undefined:Number(m.height.toFixed(3)),
    normal:m.normal?.map(v=>Number(v.toFixed(5))),source:m.source.replace(/[\u0000-\u001f]/g,' ').slice(0,32)})
}
export interface LightSurvey {
  probes:SurfaceProbe[]
  mounts:Mount[]
  placedLights:Node[]
  /** Tests the open segment between the lamp head and a surface sample. */
  visible:(source:XYZ,receiver:XYZ)=>boolean
  /** May the new fixture share the surveyed sight lines and walk space with
   * this exact set of new fixtures? Existing scene geometry is in the survey. */
  canInstall?:(mount:Mount,installed:readonly Mount[])=>boolean
  /** Adapter's reason when it found no geometrically admissible mount. */
  mountIssue?:string
}
export interface LightIntent {
  /** Stops relative to direct local light. Ambient light is outside the controls. */
  exposureEV:number
  temperature?:'warm'|'cool'|'neutral'
  strength?:number
}

const radians=Math.PI/180
const weights:XYZ=[.2126,.7152,.0722]
const sum=(a:XYZ,b:XYZ):XYZ=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]]
const sub=(a:XYZ,b:XYZ):XYZ=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]]
const scale=(a:XYZ,k:number):XYZ=>[a[0]*k,a[1]*k,a[2]*k]
const dot=(a:XYZ,b:XYZ)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
const length=(a:XYZ)=>Math.hypot(...a)
const unit=(a:XYZ)=>scale(a,1/Math.max(1e-10,length(a)))
const luma=(a:XYZ)=>dot(weights,a)
const clamp=(v:number,lo:number,hi:number)=>Math.min(hi,Math.max(lo,v))
const mean=(a:number[])=>a.length?a.reduce((s,v)=>s+v,0)/a.length:0
const max=(a:number[])=>a.reduce((v,n)=>Math.max(v,n),0)
const zero=():XYZ=>[0,0,0]

/** sRGB lamp colours enter the lighting pass in linear sRGB. */
function emissionColor(hex:string):XYZ {
  const linear=(offset:number)=>{
    const v=parseInt(hex.slice(offset,offset+2),16)/255
    return v<=.04045?v/12.92:((v+.055)/1.055)**2.4
  }
  return [linear(1),linear(3),linear(5)]
}
const colors={warm:'#ffb57a',cool:'#a8ceff',neutral:'#ffffff'}

/** A temperature request is relative to the light already on the receiver.
 * Normalize chromaticity separately from the scalar intensity fit. */
function tinted(base:XYZ,temp:NonNullable<LightIntent['temperature']>):XYZ{
  const grade=emissionColor(colors[temp])
  if(temp==='neutral'||luma(base)<1e-8)return grade
  const rgb:XYZ=[base[0]*grade[0],base[1]*grade[1],base[2]*grade[2]]
  return scale(rgb,1/Math.max(...rgb))
}
function tintEmitter(hex:string,intent:LightIntent){
  if(!intent.temperature)return hex
  const k=intent.strength??1,old=emissionColor(hex),adjusted=tinted(old,intent.temperature)
  // Fade in luminance-normalized space, then fit peak candela independently.
  const a=scale(old,1/Math.max(1e-8,luma(old))),b=scale(adjusted,1/luma(adjusted))
  const mixed=sum(scale(a,1-k),scale(b,k)),peak=Math.max(1e-8,...mixed)
  const sRGB=(v:number)=>v<=.0031308?v*12.92:1.055*v**(1/2.4)-.055
  return '#'+mixed.map(v=>Math.round(sRGB(v/peak)*255).toString(16).padStart(2,'0')).join('')
}

/** Direction of the model's local -Y axis after the renderer's YXZ Euler rotation. */
export function lightAxis(rotation:XYZ):XYZ {
  const [x,y,z]=rotation.map(v=>v*radians)
  const sx=Math.sin(x),sy=Math.sin(y),sz=Math.sin(z),cz=Math.cos(z)
  return [Math.cos(y)*sz-sy*sx*cz,-Math.cos(x)*cz,-sy*sz-Math.cos(y)*sx*cz]
}
export function aimRotation(from:XYZ,to:XYZ):XYZ {
  const axis=unit(sub(to,from))
  return [Math.acos(clamp(-axis[1],-1,1))/radians,Math.atan2(-axis[0],-axis[2])/radians,0]
}

/** Receiver illuminance per candela. Matches Three's quartic range window,
 * softened cone, inverse-square distance and Lambert incidence. */
export function directTransfer(position:XYZ,axis:XYZ,body:Pick<Light,'type'|'distance'|'cone'>,probe:SurfaceProbe):number {
  const ray=sub(probe.point,position),distance=length(ray)
  if(distance<1e-8||distance>=body.distance)return 0
  const dir=scale(ray,1/distance)
  const incidence=Math.max(0,-dot(dir,unit(probe.normal)))
  const window=(1-(distance/body.distance)**4)**2
  let gain=1
  if(body.type==='spot'){
    const half=body.cone*radians/2,outer=Math.cos(half),inner=Math.cos(half*(1-.47))
    const t=clamp((dot(dir,axis)-outer)/(inner-outer),0,1)
    gain=t*t*(3-2*t)
  }
  return incidence*window*gain/Math.max(distance*distance,.01)
}

interface Emitter {
  position:XYZ
  rotation:XYZ
  body:Light
  transfer:number[]
  original?:Node
  mount?:Mount
}

function isGuard(probe:SurfaceProbe){
  return probe.role==='protected'||(probe.role==='outside'&&(probe.baselineLuma??0)>=.72)
}

function candidateShapes(mount:Mount,targets:SurfaceProbe[],colour:string){
  // Evaluate the centroid and one uncovered extremity for long or bent strokes.
  const centre=scale(targets.reduce((p,s)=>sum(p,s.point),zero()),1/targets.length)
  const furthest=targets.reduce((a,b)=>length(sub(a.point,centre))>length(sub(b.point,centre))?a:b)
  const focus=[centre]
  if(length(sub(furthest.point,centre))>.15*length(sub(mount.position,centre)))focus.push(furthest.point)
  const shapes:{rotation:XYZ,body:Light}[]=[]
  for(const at of focus){
    const rotation=aimRotation(mount.position,at),axis=lightAxis(rotation)
    const rays=targets.map(s=>sub(s.point,mount.position))
    const angles=rays.map(v=>Math.acos(clamp(dot(axis,unit(v)),-1,1))/radians).sort((a,b)=>a-b)
    // Beam widths bracket the target patch's median and 90th-percentile angular extents.
    const widths=new Set([angles[Math.floor(angles.length*.5)]*2.5,angles[Math.floor(angles.length*.9)]*2.8,32]
      .map(v=>clamp(Math.round(v),12,155)))
    const distance=Math.max(.15,length(sub(mount.position,at)))
    for(const cone of widths)for(const reach of [1.4,2.2]){
      shapes.push({rotation,body:{kind:'light',type:'spot',cone,distance:clamp(distance*reach,.2,5000),color:colour,power:0}})
    }
  }
  return shapes
}

/** First positive fill is posed relative to 4 lx when an unlit receiver has
 * no local lamp contribution. This is an authoring reference, not inferred
 * skylight. Display readings are used only for highlight protection. */
function desired(before:XYZ,intent:LightIntent):XYZ {
  const amount=intent.strength??1
  const previous=luma(before),ratio=2**intent.exposureEV
  let value=ratio<=1?previous*ratio:previous+Math.max(4,previous)*(ratio-1)
  if(intent.temperature&&previous<1e-6&&intent.exposureEV>=0)value=Math.max(4,value)
  const tint=intent.temperature?tinted(before,intent.temperature):previous>1e-6?before:[1,1,1] as XYZ
  return sum(before,scale(sub(scale(tint,value/Math.max(1e-6,luma(tint))),before),amount))
}

export interface LightReport {
  reason:string
  /** Direct receiver estimates in lx. The outside fields are maximum absolute changes. */
  targetBefore:number
  targetAfter:number
  outsideMax:number
  protectedMax:number
  /** Weighted linear-RGB RMS residual after each fitting step, including the starting value. */
  rounds:number[]
  source:string
  coverage:number
}

/** Pure planning. Returns SDK operations for the caller's proposal; never edits a world. */
export function solveLocalLight(world:World,survey:LightSurvey,intent:LightIntent):{ops:Op[],report:LightReport}{
  if(!Number.isFinite(intent.exposureEV)||Math.abs(intent.exposureEV)>4||
    (intent.strength!==undefined&&(!Number.isFinite(intent.strength)||intent.strength<0||intent.strength>1))||
    (intent.temperature!==undefined&&!Object.hasOwn(colors,intent.temperature)))throw Error('局部曝光范围为 ±4 EV，强度范围为 0 至 1。')
  const {probes}=survey,targets=probes.filter(s=>s.role==='target')
  const report:LightReport={reason:'当前机位未命中选区表面。',targetBefore:0,targetAfter:0,outsideMax:0,protectedMax:0,rounds:[],source:'',coverage:0}
  if(!targets.length)return {ops:[],report}
  const visibility=new Map<string,(boolean|undefined)[]>()
  function transport(position:XYZ,rotation:XYZ,body:Light):number[] {
    const key=position.join(',')
    if(!visibility.has(key))visibility.set(key,[])
    const hits=visibility.get(key)!,axis=lightAxis(rotation)
    return probes.map((s,i)=>{
      const k=directTransfer(position,axis,body,s)
      return k&&(hits[i]??=survey.visible(position,s.point))?k:0
    })
  }
  const before=probes.map(zero)
  const emitters:Emitter[]=[]
  const byId=new Map(world.nodes.map(n=>[n.id,n]))
  for(const placed of survey.placedLights){
    const original=byId.get(placed.id)
    if(!original||!placed.visible||placed.body.kind!=='light'||original.body.kind!=='light')continue
    const {position,rotation,body}=placed,transfer=transport(position,rotation,body)
    const color=emissionColor(body.color)
    transfer.forEach((k,i)=>{before[i]=sum(before[i],scale(color,k*body.power))})
    if(!original.locked&&transfer.some((k,i)=>k>0&&probes[i].role==='target'))emitters.push({position,rotation,body,transfer,original})
  }
  if(intent.exposureEV>0||(intent.temperature&&intent.exposureEV>=0)){
    for(const mount of survey.mounts){
      if(survey.canInstall&&!survey.canInstall(mount,[]))continue
      if(survey.placedLights.some(n=>length(sub(n.position,mount.position))<.14))continue
      for(const {rotation,body} of candidateShapes(mount,targets,intent.temperature?colors[intent.temperature]:'#ffffff')){
        const transfer=transport(mount.position,rotation,body)
        if(transfer.some((k,i)=>k>0&&probes[i].role==='target'))emitters.push({position:mount.position,rotation,body,transfer,mount})
      }
    }
  }
  const goal=probes.map((s,i)=>s.role==='target'?desired(before[i],intent):before[i])
  const difference=goal.map((g,i)=>length(sub(g,before[i])))
  const reference=max(difference)
  const outsideCount=probes.length-targets.length
  // Normalize the two domains separately so resolution cannot swamp the brush.
  const importance=probes.map(p=>p.role==='target'?1/targets.length:(isGuard(p)?12:3)/Math.max(1,outsideCount))
  const cost=(field:XYZ[])=>field.reduce((s,v,i)=>{
    const d=sub(v,goal[i])
    return s+importance[i]*dot(d,d)
  },0)
  const initialError=cost(before)
  function fit(candidates:Emitter[]){
    let field=before.map(v=>[...v] as XYZ),error=initialError,installationCost=0
    const rounds=[Math.sqrt(error)]
    const edits=new Map<Emitter,{power:number,color:string}>()
    const activeMounts=new Map<Mount,Emitter>()

    // Bounded coordinate descent. Every update refits the remaining surface
    // residual. Hard outside/highlight bounds operate on cumulative RGB change.
    for(let pass=0;pass<6&&error>1e-12;pass++){
      let best:{lamp:Emitter,power:number,color:string,field:XYZ[],cost:number,rank:number}|undefined
      const installed=[...activeMounts.keys()]
      const addedStand=installed.some(m=>m.kind==='stand')
      const available=new Map<Mount,boolean>()
      for(const lamp of candidates){
        if(lamp.mount&&!edits.has(lamp)){
          if(activeMounts.has(lamp.mount)||installed.length>=2)continue
          if(installed.length&&survey.canInstall){
            if(!available.has(lamp.mount))available.set(lamp.mount,survey.canInstall(lamp.mount,installed))
            if(!available.get(lamp.mount))continue
          }
        }
        const current=edits.get(lamp)??lamp.body
        const colour=lamp.original?tintEmitter(lamp.body.color,intent):lamp.body.color
        const rgb=emissionColor(colour),prior=scale(emissionColor(current.color),current.power)
        let numerator=0,denominator=0,low=0,high=200000
        for(let i=0;i<probes.length;i++){
          const k=lamp.transfer[i]
          if(!k)continue
          const remainder=sub(field[i],scale(prior,k)),column=scale(rgb,k)
          numerator+=importance[i]*dot(column,sub(goal[i],remainder))
          denominator+=importance[i]*dot(column,column)
          if(probes[i].role==='target')continue
          const limit=reference*(isGuard(probes[i])?.035:.52)
          for(let c=0;c<3;c++){
            const base=before[i][c]-remainder[c]
            if(column[c]>1e-12){
              low=Math.max(low,(base-limit)/column[c])
              high=Math.min(high,(base+limit)/column[c])
            }else if(Math.abs(base)>limit)high=-1
          }
        }
        if(denominator<1e-14||high<low)continue
        const power=clamp(numerator/denominator,low,high)
        const delta=sub(scale(rgb,power),prior)
        const next=field.map((v,i)=>sum(v,scale(delta,lamp.transfer[i])))
        const score=cost(next)
        // Charge for installing a new fixture once. Express installation cost
        // as a fraction of the original squared fitting error so unit scale,
        // sample count and strength do not change the preference. A second
        // freestanding pole must recover at least 6% of that error. A bracket
        // needs 0.4%, the first floor stand 2%. Obstructing a sight line adds
        // its measured worst-view fraction. Existing power edits carry no fee.
        let installation=0
        if(lamp.mount&&!edits.has(lamp)){
          const supportCost=lamp.mount.kind==='stand' ? (addedStand ? .06 : .02) : .004
          installation=initialError*(supportCost+clamp(lamp.mount.sightOcclusion??0,0,1))
        }
        const rank=score+installation
        if(rank<(best?.rank??error)-Math.max(1e-10,error*.001))best={lamp,power,color:colour,field:next,cost:score,rank}
      }
      if(!best)break
      installationCost+=best.rank-best.cost
      edits.set(best.lamp,{power:best.power,color:best.color})
      if(best.lamp.mount)activeMounts.set(best.lamp.mount,best.lamp)
      field=best.field
      error=best.cost
      rounds.push(Math.sqrt(error))
    }
    return {edits,field,rounds,rank:error+installationCost}
  }
  // Solve the complete existing-light + bracket alternative first. One
  // greedy pass over every mount can consume both fixture slots before it
  // finds an adequate pair of wall or soffit lights. Opening floor space to
  // equipment costs another 6% of the initial squared residual once per rig.
  const fixed=emitters.filter(lamp=>lamp.mount?.kind!=='stand')
  let winner=fit(fixed)
  if(fixed.length<emitters.length&&(!winner.edits.size||winner.rank>initialError*.06)){
    const mixed=fit(emitters)
    const occupiesFloor=[...mixed.edits.keys()].some(lamp=>lamp.mount?.kind==='stand')
    const floorCost=occupiesFloor&&winner.edits.size ? initialError*.06 : 0
    if(mixed.rank+floorCost<winner.rank)winner=mixed
  }
  const {field,edits}=winner
  report.rounds=winner.rounds
  const ops:Op[]=[],sources:string[]=[]
  for(const [lamp,edit] of edits){
    const n=lamp.original
    if(n&&n.body.kind==='light'){
      if(Math.abs(edit.power-n.body.power)<1e-7&&edit.color===n.body.color)continue
      ops.push({op:'replace',node:{...n,body:{...n.body,...edit}}})
      sources.push(n.name)
    }else if(lamp.mount&&edit.power>1e-7){
      const m=lamp.mount
      ops.push({op:'insert',node:{id:makeId('light'),name:'局部聚光 · '+m.source.slice(0,80),group:'局部布光',note:mountNote(m),
        snap:'absolute',position:lamp.position,rotation:lamp.rotation,body:{...lamp.body,...edit}}})
      sources.push(m.source)
    }
  }
  const targetIndices=probes.map((p,i)=>p.role==='target'?i:-1).filter(i=>i>=0)
  report.targetBefore=mean(targetIndices.map(i=>luma(before[i])))
  report.targetAfter=mean(targetIndices.map(i=>luma(field[i])))
  const shift=(i:number)=>Math.abs(luma(field[i])-luma(before[i]))
  report.outsideMax=max(probes.map((p,i)=>p.role==='target'?0:shift(i)))
  report.protectedMax=max(probes.map((p,i)=>isGuard(p)?shift(i):0))
  report.source=sources.join('、')
  report.coverage=targetIndices.filter(i=>difference[i]>1e-6&&length(sub(goal[i],field[i]))<difference[i]*.8).length/targets.length
  report.reason=ops.length?'已按选内表面与选外约束拟合直接光。':intent.exposureEV<0?'选区内没有可单独压暗的可调灯光贡献。':survey.mountIssue??'没有找到能在保护选外表面的同时改善目标的灯位或灯功率。'
  return {ops,report}
}
