import { changes, Session, type Node, type Op, type View, type World } from '../../../sdk/index.js'
import type { Viewport } from '../../../renderer/viewport.js'
import type { Media } from '../../../renderer/library.js'
import { unpack } from '../../../renderer/surfaces.js'
import { gather, picture, visibleObjects, type LightSelection } from '../../../renderer/lookdev/local-light/spatial.js'
import { solveLocalLight } from '../../../renderer/lookdev/local-light/solver.js'
import type { LightPlanner } from './planner.js'

export type LocalSelection=LightSelection
type Probe=ReturnType<typeof gather>['probes'][number]

// Read the shaded attachment before viewport outlines. The target will be
// checked at the same UV, eye, projection and simulation time on each pass.
function samplePicture(view:Viewport,shot:View,probes:Probe[]){
  const surfaces=view.measure(shot)
  const data=picture(view,shot,surfaces)
  const linear=(c:number)=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4
  return probes.map(p=>{
    const [u,v]=p.uv
    const offset=4*(Math.min(surfaces.height-1,Math.floor(v*surfaces.height))*surfaces.width+
      Math.min(surfaces.width-1,Math.floor(u*surfaces.width)))
    const key=unpack(surfaces.id,offset)
    const i=offset
    const r=linear(data[i]/255),g=linear(data[i+1]/255),b=linear(data[i+2]/255)
    return {y:.2126*r+.7152*g+.0722*b,r,g,b,rb:(r-b)/(r+g+b+.002),clipped:Math.max(data[i],data[i+1],data[i+2])>=254,
      object:surfaces.keys[key]??key,depth:unpack(surfaces.depth,offset)}
  })
}
type Picture=ReturnType<typeof samplePicture>
function feedback(probes:Probe[],before:Picture,after:Picture){
  let y0=0,y1=0,rb=0,count=0,outside=0,spill=0,peak=0,clipped=0,protectedCount=0,occluded=0,colorSpill=0,colorPeak=0
  probes.forEach((p,i)=>{
    const a=before[i],b=after[i],delta=Math.abs(b.y-a.y)
    if(p.role==='target'){
      if(a.object!==b.object||Math.abs(a.depth-b.depth)>3){occluded++;return}
      y0+=a.y;y1+=b.y;rb+=b.rb-a.rb;count++
    }
    else{
      const rgbChange=Math.max(Math.abs(a.r-b.r),Math.abs(a.g-b.g),Math.abs(a.b-b.b))
      spill+=delta;colorSpill+=rgbChange;outside++
      if(p.role==='protected'){
        peak=Math.max(peak,delta);colorPeak=Math.max(colorPeak,rgbChange);protectedCount++;if(b.clipped&&!a.clipped)clipped++
      }
    }
  })
  return {targetBefore:y0/Math.max(1,count),targetAfter:y1/Math.max(1,count),
    displayEV:count?Math.log2((y1+.001*count)/(y0+.001*count)):0,warmthDelta:rb/Math.max(1,count),
    spillMean:spill/Math.max(1,outside),colorSpill:colorSpill/Math.max(1,outside),colorPeak,protectedPeak:peak,
    newClips:clipped,targets:count,outside,protectedCount,occluded}
}
type Feedback=ReturnType<typeof feedback>
function score(f:Feedback,exposure:number,temperature?:string){
  const sign=temperature==='warm'?1:temperature==='cool'?-1:0
  return Math.abs(f.displayEV-exposure)+4*f.colorSpill+5*f.colorPeak+f.newClips+2*f.occluded/Math.max(1,f.targets+f.occluded)+
    (sign?Math.max(0,.025-sign*f.warmthDelta)*3:0)
}
function protectedFrame(f:Feedback){
  return f.protectedPeak<=.035&&f.colorPeak<=.06&&!f.newClips&&f.occluded<=.08*(f.targets+f.occluded)&&f.targets>0
}
function effective(f:Feedback,ev:number,temperature?:string){
  return (!ev||Math.sign(ev)*f.displayEV>=Math.min(.045,Math.abs(ev)*.25))&&
    (temperature!=='warm'&&temperature!=='cool'||(temperature==='warm'?1:-1)*f.warmthDelta>=.002)
}
function lightEdits(before:World,after:World):Op[]{
  const diff=changes(before,after)
  if(diff.fields.length||diff.removed.length)throw Error('请先处理当前工程预览。')
  const next=new Map(after.nodes.map(n=>[n.id,n]))
  return [...diff.added,...diff.modified].map(id=>{
    const node=next.get(id)!
    if(node.body.kind!=='light')throw Error('请先处理当前布景预览。')
    return {op:diff.added.includes(id)?'insert':'replace',node}
  })
}
function scaleChange(initial:World,nodes:Node[],factor:number):Op[]{
  const old=new Map(initial.nodes.map(n=>[n.id,n]))
  return nodes.map(node=>{
    if(node.body.kind!=='light')throw Error('只能微调工程灯具。')
    const prior=old.get(node.id)?.body
    const first=prior?.kind==='light'?prior.power:0
    const power=Math.max(0,Math.min(200000,first+(node.body.power-first)*factor))
    return {op:old.has(node.id)?'replace':'insert',node:{...node,body:{...node.body,power}}}
  })
}

/** Mount the renderer adapter once. Call from a serialized editor action.
 * Session.approve/discard remain explicit host actions. An in-flight async
 * plan checks both the confirmed revision and the outstanding preview ID. */
export async function proposeLocalLight(session:Session,viewport:Viewport,media:Media,
  selection:LocalSelection,text:string,planner:LightPlanner,signal?:AbortSignal){
  const revision=session.revision,pending=session.preview,base=pending?.world??session.world
  if(pending?.mode==='undo'||pending?.mode==='redo')throw Error('请先处理撤销或重做预览。')
  if(pending)lightEdits(session.world,base)
  const check=()=>{
    signal?.throwIfAborted()
    if(session.revision!==revision||session.preview?.id!==pending?.id)throw Error('工程或预览已变化，请重新规划。')
  }
  const show=async(w:World)=>{
    if(!await viewport.show(w,media,w.nodes.length===0,session.world))throw Error('视口已切换，请重新规划。')
    check()
  }
  const originalView=viewport.view(),shot=selection.mask?.view??originalView
  const previouslyShown=viewport.active?.site.world??base,paused=viewport.paused
  viewport.paused=true
  try{
    await show(base)
    const inventory=visibleObjects(viewport,shot).map(({id,name})=>({id,name}))
    const direction=await planner.plan({text,visible:inventory,selected:selection.ids??[],painted:!!selection.mask},signal)
    check()
    const protectIds=[...new Set([...(selection.protectIds??[]),...direction.protectIds])]
    const survey=gather(viewport,{...selection,ids:direction.targetIds,protectIds},shot)
    let solution=solveLocalLight(base,survey,direction.intent)
    if(!solution.ops.length)throw Error(solution.report.reason)
    const baseline=samplePicture(viewport,shot,survey.probes)
    // Private Session holds trials while the reviewed host proposal is intact.
    const trials=new Session(base)
    const wanted=Math.log2(1+(2**direction.intent.exposureEV-1)*(direction.intent.strength??1)),temp=direction.intent.temperature
    const rounds:Feedback[]=[]
    let best:{world:World,measured:Feedback,report:typeof solution.report,loss:number}|undefined
    for(let placement=0;placement<3&&solution.ops.length;placement++){
      let attempt=trials.propose(solution.ops,'灯位初解').world
      const d=changes(base,attempt),lights=attempt.nodes.filter(n=>d.added.includes(n.id)||d.modified.includes(n.id))
      for(let fit=0;fit<4;fit++){
        await show(attempt)
        const f=feedback(survey.probes,baseline,samplePicture(viewport,shot,survey.probes))
        rounds.push(f)
        const loss=score(f,wanted,temp)
        const good=effective(f,wanted,temp)&&protectedFrame(f)
        if(good&&(!best||loss<best.loss))best={world:attempt,measured:f,report:solution.report,loss}
        if(good&&Math.abs(f.displayEV-wanted)<.15||fit===3||f.occluded>.08*(f.targets+f.occluded))break
        // Estimate power from the measured linear-display gain. A directionally
        // ineffective beam needs a different mount, not unlimited amplification.
        if(wanted&&Math.abs(f.displayEV)<.015&&fit>0)break
        const ratio=(2**wanted-1)/(2**f.displayEV-1)
        const factor=!protectedFrame(f)?.35:wanted?Math.max(.10,Math.min(4,Number.isFinite(ratio)&&ratio>0?ratio:2)):1
        if(Math.abs(factor-1)<.04)break
        const ops=scaleChange(base,attempt.nodes.filter(n=>lights.some(l=>l.id===n.id)),factor)
        const raw=new Map(attempt.nodes.map(n=>[n.id,n]))
        if(ops.every(op=>(op.op==='insert'||op.op==='replace')&&op.node.body.kind==='light'&&
          Math.abs((op.node.body.power??55)-(raw.get(op.node.id)!.body as {power:number}).power)<.001))break
        try{attempt=trials.propose(ops,'实测修正').world}catch(e){
          if((e as Error).message.includes('与当前工程一致'))break
          throw e
        }
      }
      if(best&&Math.abs(best.measured.displayEV-wanted)<.22||!d.added.length)break
      const used=lights.filter(n=>d.added.includes(n.id)).map(n=>n.position.join(','))
      survey.mounts=survey.mounts.filter(m=>!used.includes(m.position.join(',')))
      solution=solveLocalLight(base,survey,direction.intent)
    }
    if(!best)throw Error('同机位实测未得到符合方向、遮挡和高光要求的变化。请调整笔迹或换一个可照到的表面。')
    const {world:winner,measured,report}=best
    await show(winner)
    check()
    const proposal=session.propose(lightEdits(session.world,winner),'局部布光 · '+text.slice(0,80),revision)
    return {proposal,direction,report,measured,rounds,reviewedStations:survey.reviewedStations,
      partial:Math.abs(measured.displayEV-wanted)>.22}
  }catch(error){
    if(session.revision===revision&&session.preview?.id===pending?.id&&!signal?.aborted){
      await viewport.show(previouslyShown,media,previouslyShown.nodes.length===0,session.world)
    }
    throw error
  }finally{viewport.paused=paused}
}
