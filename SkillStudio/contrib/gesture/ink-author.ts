import {createBlockSkill} from '../../sdk/blocks'
import {graphOf,reviseGraph} from '../../sdk/board'
import {modify,projectSchema,type Project} from '../../sdk/document'
import {contourDocument,containsPoint,previewContour,proposeContour,type ContourDocument,type ContourEdit} from '../brush/contours'
import type {InkInput} from './ink'

export interface InkWork {format:'gesture/work@1',project:Project,contours:ContourDocument}
export function readWork(input:unknown):InkWork{
  const v=input as Partial<InkWork>|null
  if(v?.format!=='gesture/work@1')throw Error('请选择保存的笔迹作品')
  const project=projectSchema.parse(v.project),contours=contourDocument.parse(v.contours)
  if(contours.layers.some(l=>!project.skills.some(s=>s.id===l.id)))throw Error('轮廓引用的节点不存在')
  return {format:v.format,project,contours}
}

export function inkCandidate(work:InkWork,input:InkInput){
  const {context,points,source}=input
  let project=work.project
  const {text,tool,nodeId,frame}=context
  if(context.project!==project)throw Error('笔迹来自上一版作品')
  const rotationGuide=source==='stroke'&&tool==='field'&&/转|旋/.test(text)
  let edit:ContourEdit|undefined,radius:number|undefined
  if(source==='sketch')edit={type:'create',kind:'prop',points}
  else if(source==='stroke'){
    if(rotationGuide){
      const caster=project.actors[0].pos
      if(points.length<4||!containsPoint(points,[caster.x,caster.z]))throw Error('请围绕角色画一圈')
      radius=Math.min(5,Math.max(.1,points.reduce((sum,[x,z])=>sum+Math.hypot(x-caster.x,z-caster.z),0)/points.length))
      if(Math.hypot(points[0][0]-points.at(-1)![0],points[0][1]-points.at(-1)![1])>radius*.65)throw Error('请画出完整的旋转范围')
      // A circle describes the sweep envelope. An uploaded or hand-drawn blade retains its own silhouette.
      edit={type:'create',kind:'prop',points:[[.25,-.045],[.45,-.09],[1.22,-.075],[1.48,0],[1.22,.075],[.45,.09],[.25,.045]]}
    }else if(tool==='field'||tool==='prop'||tool==='stroke')edit={type:'create',kind:tool,points}
    else if(tool==='edge'||tool==='reshape')edit={type:tool,id:nodeId,points}
    else throw Error('请先选择画笔')
  }
  const result=previewContour(work.contours,{selectedId:nodeId,frame,fps:project.fps,text,edit})
  const {id}=result
  let contours=result.document
  if(radius!==undefined)contours=proposeContour(contours,{id,type:'parameters',values:{radius}}).document
  const layer=contours.layers.find(l=>l.id===id)
  if(!layer)throw Error('请先选择要改的对象')
  const previous=work.contours.layers.find(l=>l.id===id)
  if(!previous){
    const name={field:'地面蓄力',prop:'旋转道具',stroke:'地面笔划'}[layer.kind]
    const s={...createBlockSkill(name),id,charge:layer.kind==='field',action:layer.kind==='field'?'gather' as const:'sweep' as const,
      pattern:'field' as const,release:layer.kind==='field'?layer.wait:.4,target:'self' as const,
      prop:layer.kind==='prop'?'blade' as const:'none' as const,area:layer.radius}
    const graph=graphOf(project)
    project=reviseGraph({...project,skills:[...project.skills,s],graph},graph.edges,graph.positions)
  }else{
    const locked=project.locks.some(l=>l.id===id&&l.part===(layer.kind==='field'?'impact':'body'))
    if(locked&&(layer.spin!==previous.spin||JSON.stringify(layer.outline)!==JSON.stringify(previous.outline)))throw Error('所选对象已锁定')
    if(layer.wait!==previous.wait){
      const wait=Math.max(.25,layer.wait)
      project=modify(project,id,{release:wait})
      if(wait!==layer.wait)contours=proposeContour(contours,{id,type:'parameters',values:{wait}}).document
    }
  }
  if(layer.kind==='field'&&layer.lift>0&&layer.lift!==previous?.lift){
    const graph=graphOf(project)
    const edge=graph.edges.find(e=>e.from===id&&graph.behaviors?.[e.to]?.kind==='launch')
    const child=edge?project.skills.find(s=>s.id===edge.to)!:createBlockSkill('击飞')
    if(project.locks.some(l=>l.id===child.id&&l.part==='casting'))throw Error('击飞节点已锁定')
    const behaviors={...graph.behaviors,[child.id]:{kind:'launch' as const,duration:.55,height:layer.lift,distance:0}}
    const skills=edge?project.skills:[...project.skills,child]
    project=reviseGraph({...project,skills,graph:{...graph,behaviors}},
      edge?graph.edges:[...graph.edges,{from:id,to:child.id,when:'contact',wait:0,passive:true}],graph.positions)
  }
  return {work:{...work,project,contours},id}
}
