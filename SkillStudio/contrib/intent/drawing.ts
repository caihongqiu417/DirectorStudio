import {createBlockSkill} from '../../sdk/blocks.js'
import {graphOf, reviseGraph} from '../../sdk/board.js'
import {followup} from '../../sdk/followup.js'
import {matchPaper} from './paper.js'
import {sampleLines} from './sketch-features.js'
import {modify, projectSchema} from '../../sdk/document.js'
import type {Candidate, PlanInput} from './index.js'

export type XY={x:number;y:number}
export type InkStroke={pixels:XY[];ground?:XY[]} // ground uses x and z in metres
export type VisibleBlade={nodeId:string;actorId:number;phase:'spin';castStart:number;grip:XY;tip:XY;scale:number}
export interface FrameInk {
  revision:number
  frame:number
  activeId:string|null
  selectedIds:readonly string[]
  /** Ground coordinates of caster's feet in this frame. */
  center:XY
  blades:VisibleBlade[]
  actors?:{id:number;pixel:XY}[]
  strokes:InkStroke[]
  /** Uncalibrated marks on paper, optionally cropped by the player. */
  paper?:XY[]
}
const length=(a:XY,b:XY)=>Math.hypot(a.x-b.x,a.y-b.y)
const good=(p:XY)=>Number.isFinite(p.x)&&Number.isFinite(p.y)
function inside(poly:XY[],p:XY){
  let yes=false
  for(let i=0,j=poly.length-1;i<poly.length;j=i++){
    const a=poly[i],b=poly[j]
    if((a.y>p.y)!==(b.y>p.y)&&p.x<(b.x-a.x)*(p.y-a.y)/(b.y-a.y)+a.x)yes=!yes
  }
  return yes
}
function radius(stroke:InkStroke,center:XY){
  const points=stroke.ground
  if(!points||points.length<8||points.length!==stroke.pixels.length||!points.every(good))throw Error('请沿地面把想亮的范围圈一圈。')
  const distances=points.map(p=>length(p,center)).sort((a,b)=>a-b)
  const r=distances[Math.floor(points.length/2)]
  const angles=new Set(points.map(p=>Math.floor((Math.atan2(p.y-center.y,p.x-center.x)+Math.PI)*12/(2*Math.PI))%12))
  if(r<.1||r>8||length(points[0],points.at(-1)!)>r*.38||angles.size<11||
     distances[0]<r*.72||distances.at(-1)!>r*1.28)throw Error('这招从脚下向外放，请围着角色画一个闭合的圆。')
  return Math.round(r*100)/100
}
const windup='(?:蓄力|蓄势|聚力)(?:的时候|期间|时)?(?:就|先)?(?:点亮|亮|显示|标出)(?:这块|这里|这个圈|画的范围|范围)'
const launch='(?:蓄完|蓄力完|蓄满|结束)(?:时|后)?(?:就|再)?(?:让(?:里面|圈内|范围内)的?(?:人|英雄|对手)(?:飞|弹起)(?:一点|一些)?|击飞(?:里面|圈内|范围内)的?(?:人|英雄|对手))'
const requestRange=new RegExp('^'+windup+'[，,、 ]*'+launch+'[。！]?$')
const requestSpin=/^(?:(?:我想(?:要)?)?(?:让(?:它|我|角色))?(?:这么|这样|原地)?(?:转|转圈圈?|转起来|旋转|绕一圈)|我想要一个(?:类似.{1,16}的)?转圈圈的技能)[。！]?$/

export function drawingPlan(input:PlanInput,ink:FrameInk):Candidate|undefined{
  const {revision}=input
  let project=input.project,selectedId=input.selectedIds[0]??input.activeId,summary=''
  try{
    if(ink.revision!==revision||ink.frame!==Math.round(input.time*project.fps))throw Error('画这笔之后画面变了，请停在要改的那一帧重新画。')
    if(ink.activeId!==input.activeId||ink.selectedIds.length!==input.selectedIds.length||ink.selectedIds.some(id=>!input.selectedIds.includes(id)))throw Error('画这笔之后选区变了，请重新点选并画出要改的地方。')
    if(input.selectedIds.length>1)throw Error('请点选这次想改的那一招。')
    if(!good(ink.center)||ink.strokes.length>48||ink.strokes.some(s=>s.pixels.length<2||s.pixels.length>4096||!s.pixels.every(p=>good(p)&&Math.abs(p.x)<16384&&Math.abs(p.y)<16384)))throw Error('请重新画出要改的位置。')
    const skill=project.skills.find(s=>s.id===selectedId)
    if(selectedId&&!skill)throw Error('刚才选中的节点已不存在。')
    const t=input.text.trim(),strokes=ink.strokes
    const paper=ink.paper??(!skill&&strokes.length>1?sampleLines(strokes.map(s=>s.pixels)):undefined)
    if(paper){
      const match=matchPaper(paper)
      const named=t.match(/^(?:这是|画的是|拿着)(?:一把)?剑[，, ]*(.*)$/)
      const motion=named?named[1]:t
      if((match.label==='sword'||named)&&(!motion||requestSpin.test(motion))){
        if(requestSpin.test(motion)){
          const result=followup(project,'新建旋转技能')!
          project=result.project;selectedId=result.selectedId
        }else{
          const node={...createBlockSkill('手里的剑'),prop:'blade' as const}
          project={...project,skills:[...project.skills,node]};selectedId=node.id
        }
        summary=motion?'草图里的剑按这句话旋转；范围先用默认值':'草图里的剑已放到手里'
      }else if(match.label==='circle'&&(requestSpin.test(t)||requestRange.test(t))){
        const mechanism=requestSpin.test(t)?'新建旋转技能':'新建蓄力范围击飞技能'
        const result=followup(project,mechanism)!
        project=result.project;selectedId=result.selectedId
        summary='按草图和文字预览；纸上没有比例尺，范围先用默认值'
      }else if(match.label==='circle'&&!t){
        const node={...createBlockSkill('蓄力范围'),action:'gather' as const,pattern:'field' as const,target:'self' as const,showRange:true,area:2.6}
        project={...project,skills:[...project.skills,node]};selectedId=node.id
        summary='草图没有比例尺，先预览脚下 2.6 米范围'
      }else throw Error('我没看清想用的部分。可以在草图上圈出那一处，再说它怎么动。')
    }else if(strokes.length>=2){
      if(t&&!/^(?:这把|这把剑|剑)(?:再)?(?:大点|大一点|更大|长一点|长点)[。！]?$/.test(t))throw Error('这一笔想改剑的哪一点？')
      const polygon=strokes[0].pixels
      if(polygon.length<4||length(polygon[0],polygon.at(-1)!)>15)throw Error('先圈住正在转的剑，再画出新的剑尖。')
      const hits=ink.blades.filter(b=>b.actorId===project.actors[0].id&&b.phase==='spin'&&skill&&input.time>=b.castStart+skill.release&&input.time<b.castStart+skill.release+skill.duration&&inside(polygon,{x:(b.grip.x+b.tip.x)/2,y:(b.grip.y+b.tip.y)/2}))
      if(hits.length!==1||!skill||hits[0].nodeId!==skill.id||skill.prop!=='blade'||!skill.spin)throw Error('请停在转剑的画面，只圈住选中节点的那把剑。')
      if(!t&&ink.actors?.some(a=>inside(polygon,a.pixel)))throw Error('圈里有角色还有剑。请只圈住想改的那把剑。')
      const blade=hits[0],points=strokes.slice(1).flatMap(s=>s.pixels),len=length(blade.grip,blade.tip)
      if(!Number.isFinite(len)||len<8||!Number.isFinite(blade.scale)||blade.scale!==(skill.propScale??1))throw Error('剑的朝向或尺寸发生了变化，请换个机位再画。')
      const ax=(blade.tip.x-blade.grip.x)/len,ay=(blade.tip.y-blade.grip.y)/len
      const ext=points.map(p=>(p.x-blade.grip.x)*ax+(p.y-blade.grip.y)*ay)
      if(!ext.some(v=>v>=-12&&v<=len+12)||points.some(p=>Math.abs((p.x-blade.grip.x)*ay-(p.y-blade.grip.y)*ax)>Math.max(16,len*.45)))throw Error('请在剑身或剑尖附近画出新的边。')
      const scale=Math.round(blade.scale*ext.reduce((a,b)=>Math.max(a,b),0)/len*100)/100
      if(scale<=0||t&&scale<=blade.scale)throw Error('想让剑更长，可以把剑尖画得再远一些。')
      project=modify(project,skill.id,{propScale:scale})
      summary='只调整旋转时这把剑的尺寸'
    }else if(strokes.length===1){
      const r=radius(strokes[0],ink.center)
      if(requestSpin.test(t)){
        const node={...createBlockSkill('持剑回旋'),action:'sweep' as const,prop:'blade' as const,pattern:'field' as const,target:'self' as const,area:r,release:.4,duration:2,spin:1,propScale:1}
        project={...project,skills:[...project.skills,node]}
        selectedId=node.id
        summary='沿画出的圈持剑旋转'
      }else{
        const launch=requestRange.test(t)
        if(t&&!launch&&!/^(?:把圈画小|圈小一点|就亮这块|亮这块|范围改成这样)$/.test(t))throw Error('这句话和地面上的圈想改哪一处？')
        if(launch||!skill){
          const node={...createBlockSkill('蓄力范围'),pattern:'field' as const,action:'gather' as const,target:'self' as const,charge:true,release:1.5,area:r,showRange:true}
          selectedId=node.id
          project={...project,skills:[...project.skills,node]}
          if(launch){
            const child=createBlockSkill('击飞')
            const graph=graphOf(project)
            project={...project,skills:[...project.skills,child],graph:{...graph,behaviors:{...graph.behaviors,[child.id]:{kind:'launch',height:.55,distance:0,duration:.65}}}}
            project=reviseGraph(project,[...graph.edges,{from:node.id,to:child.id,when:'contact',passive:true,wait:0}],graph.positions)
          }
        }else{
          if(skill.pattern!=='field')throw Error('这段没有能跟着圆圈改的脚下范围。')
          project=modify(project,skill.id,{area:r})
        }
        summary='脚下范围 '+r+' 米'+(launch?'，蓄完击飞圈内的人':'')
      }
    }else if(t){
      const result=followup(project,t,skill?.id)
      if(!result)return
      if(result.question)throw Error(result.question)
      project=result.project
      selectedId=result.selectedId
      summary=t
    }else throw Error('请画出范围，或圈住画面里想改的剑。')
    return {project:projectSchema.parse(project),selectedId,summary,unresolved:[],revision}
  }catch(e){
    return {project:input.project,selectedId:input.selectedIds[0]??input.activeId,summary:'未生成修改',unresolved:[e instanceof Error?e.message:'笔迹无法解释'],revision}
  }
}
