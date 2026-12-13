import {graphOf} from './board.js'
import {createBlockSkill} from './blocks.js'
import {choreograph} from './choreography.js'
import {fields,modify,projectSchema,pt,type Project} from './document.js'
import {followup} from './followup.js'
import type {Point} from './model.js'

type Screen={x:number,y:number}
/** 原点为画面左上，坐标按可绘制区域宽高归一化。 */
export type Stroke={points:Screen[]}
type Context={time:number,ground:(p:Screen)=>Point|null,caster:Screen,tip?:Screen}
type Answer={project:Project,selectedId:string,question?:string}
type Part='area'|'spin'|'prop'|'path'
const distance=(a:Screen,b:Screen)=>Math.hypot(a.x-b.x,a.y-b.y)
const round=(v:number)=>Number(v.toFixed(3))+0 // 归档前将 -0 统一为 0

function nearSegment(p:Screen,a:Screen,b:Screen){
  const dx=b.x-a.x,dy=b.y-a.y,d2=dx*dx+dy*dy
  const u=d2?Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/d2)):0
  return Math.hypot(p.x-a.x-u*dx,p.y-a.y-u*dy)
}

// 触控笔上报速率各异。长笔画按弧长取样，保留两端，防止只保存前半圈。
function compact({points}:Stroke):Stroke{
  if(points.length<=128)return {points}
  const arc=[0]
  for(let i=1;i<points.length;i++)arc.push(arc[i-1]+distance(points[i-1],points[i]))
  const total=arc.at(-1)!
  if(!total)return {points:[points[0]]}
  let j=1
  const saved=[points[0]]
  for(let i=1;i<127;i++){
    const at=total*i/127
    while(j<points.length-1&&arc[j]<at)j++
    const a=points[j-1],b=points[j],u=(at-arc[j-1])/(arc[j]-arc[j-1])
    saved.push({x:a.x+(b.x-a.x)*u,y:a.y+(b.y-a.y)*u})
  }
  return {points:[...saved,points.at(-1)!]}
}

function outline({points}:Stroke){
  let minX=1,maxX=0,minY=1,maxY=0,twiceArea=0,length=0
  for(let i=0;i<points.length;i++){
    const a=points[i],b=points[(i+1)%points.length]
    minX=Math.min(minX,a.x);maxX=Math.max(maxX,a.x)
    minY=Math.min(minY,a.y);maxY=Math.max(maxY,a.y)
    twiceArea+=a.x*b.y-a.y*b.x
    if(i+1<points.length)length+=distance(a,b)
  }
  const size=Math.max(maxX-minX,maxY-minY)
  const closed=points.length>=4&&Math.abs(twiceArea)>.1*size*size&&distance(points[0],points.at(-1)!)<=size*.34
  function contains(q:Screen){
    let inside=false
    for(let i=0,j=points.length-1;i<points.length;j=i++){
      const a=points[i],b=points[j]
      if((a.y>q.y)!==(b.y>q.y)&&q.x<a.x+(b.x-a.x)*(q.y-a.y)/(b.y-a.y))inside=!inside
    }
    return closed&&inside
  }
  return {points,length,closed,size,contains}
}

// 在世界 XZ 平面拟合圆，不使用屏幕包围盒的中心和宽度。
// 以均值为原点解 |p|² = 2 c·p + k 最小二乘，减小远离原点时的误差。
function circle(points:Point[]){
  const n=points.length
  const x=points.reduce((sum,p)=>sum+p.x,0)/n,z=points.reduce((sum,p)=>sum+p.z,0)/n
  let xx=0,xz=0,zz=0,bx=0,bz=0
  for(const p of points){
    const u=p.x-x,v=p.z-z,r2=u*u+v*v
    xx+=u*u;xz+=u*v;zz+=v*v;bx+=u*r2;bz+=v*r2
  }
  const det=xx*zz-xz*xz
  if(det<=1e-6*(xx+zz)**2)return
  const cx=x+(bx*zz-bz*xz)/(2*det),cz=z+(bz*xx-bx*xz)/(2*det)
  const area=points.reduce((sum,p)=>sum+Math.hypot(p.x-cx,p.z-cz),0)/n
  return {zone:pt(round(cx),round(cz)),area:round(area)}
}

// 与 native/skill.cpp 的轨迹一致，右向为 (dz, -dx)，侧移为 bend * 4u(1-u)。
function route(points:Point[]){
  const start=points[0],end=points.at(-1)!
  const dx=end.x-start.x,dz=end.z-start.z,d=Math.hypot(dx,dz)
  if(d<.1)return
  let top=0,bottom=0
  for(const p of points){
    const x=p.x-start.x,z=p.z-start.z,u=(x*dx+z*dz)/(d*d)
    if(u<=0||u>=1)continue
    const weight=4*u*(1-u)
    top+=weight*(x*dz-z*dx)/d
    bottom+=weight*weight
  }
  const bend=bottom<1e-6?0:round(top/bottom)
  return {goal:pt(round(end.x),round(end.z)),bend:Math.abs(bend)<.04?0:bend}
}

/** 只生成候选。重画同一对象的同一部分替换其笔迹，其他对象与笔迹不动。 */
export function drawChange(p:Project,id:string|undefined,strokes:Stroke[],text:string,ctx:Context):Answer{
  const ask=(question:string):Answer=>({project:p,selectedId:id||p.skills[0]?.id||'',question})
  if(!strokes.length)return followup(p,text,id)??ask('想改哪里？可以在画面上圈出来。')
  if(!Number.isFinite(ctx.time)||ctx.time<0||ctx.time>86400||strokes.some(s=>s.points.some(q=>
    !(q.x>=0&&q.x<=1&&q.y>=0&&q.y<=1))))return ask('请在当前画面内重新画一次。')
  const saved=strokes.filter(s=>s.points.length).map(compact)
  if(saved.length>16)return ask('一次最多保留 16 笔，请分开画。')
  const traces=saved.map(outline).filter(s=>s.size>.007).sort((a,b)=>b.length-a.length)
  if(!traces.length)return ask('请画一条长一点的线，或圈出想改的地方。')
  const graph=graphOf(p)
  let selected=id||undefined
  while(selected&&graph.behaviors?.[selected]){
    const edge=graph.edges.find(e=>e.to===selected)
    if(!edge)break
    selected=edge.from
  }
  const skill=p.skills.find(s=>s.id===selected)
  if(id&&!skill)return ask('选中的技能已经不存在，请重新选择。')
  function keep(project:Project,skillId:string,part:Part):Answer{
    const ink=(project.ink??[]).filter(k=>k.skillId!==skillId||k.part!==part)
    ink.push({skillId,part,time:ctx.time,strokes:saved})
    const result=projectSchema.safeParse({...project,ink})
    if(!result.success)return ask('这次笔迹无法保存，请减少笔画或缩短线条后再试。')
    return {project:result.data,selectedId:skillId}
  }
  const t=text.replace(/\s+/g,'')
  const loop=traces.find(s=>s.closed)
  const field=/蓄力|蓄完|蓄势|地上|地面|亮这|范围|里面的人|圈内|击飞|法阵/.test(t)
  const turn=/这么转|这样转|转起来|旋转|转圈|绕着转|回旋|转一圈/.test(t)
  const fly=/飞行|轨迹|弹道|沿着|飞到|飞过去|路线/.test(t)
  const prop=/这把|道具|剑|光刃|刀刃/.test(t)
  const around=traces.some(s=>s.contains(ctx.caster))
  const rotating=skill?.spin&&skill.prop==='blade'
  // 只用当前帧可见物的位置。沿角色到末端的方向量轮廓伸长量，圈选本身不改变作用半径。
  const tip=ctx.tip
  const span=tip?distance(ctx.caster,tip):0
  let onTip=false,extent=1
  if(tip&&span>.005){
    for(const s of traces){
      if(s.contains(ctx.caster)&&!prop)continue
      if(s.contains(tip))onTip=true
      for(const [i,q] of s.points.entries()){
        if(i&&nearSegment(tip,s.points[i-1],q)<Math.max(.025,span*.28))onTip=true
        const x=q.x-ctx.caster.x,y=q.y-ctx.caster.y
        const dx=tip.x-ctx.caster.x,dy=tip.y-ctx.caster.y
        if(Math.abs(x*dy-y*dx)<span*span*.42)extent=Math.max(extent,(x*dx+y*dy)/(span*span))
      }
    }
  }
  if(rotating&&!field&&!fly&&(prop||onTip&&!turn)){
    const [min,max,step]=fields.propScale.limits!
    const old=skill.propScale??1
    const factor=/小点|小一|缩小|短点|短一|缩短/.test(t) ? .8 : Math.max(1.2,Math.min(2,extent))
    const propScale=round(Math.max(min,Math.min(max,Math.round(old*factor/step)*step)))
    if(propScale===old)return ask('大小已到上限或下限，要保留现在的大小吗？')
    return keep(modify(p,skill.id,{propScale}),skill.id,'prop')
  }
  if(!field&&!fly&&(turn||around&&!skill?.showRange)){
    const result=rotating?followup(p,t,skill.id)??{project:p,selectedId:skill.id}:
      followup(p,'我想要一个转圈的技能')!
    if(result.question)return result
    return keep(result.project,result.selectedId,'spin')
  }
  if(prop)return ask('请先选中旋转的技能，再圈出想改的道具。')
  if(field&&!loop&&!fly)return ask('想让哪块地面亮起来？请沿着边缘画一圈。')
  if(loop&&traces.filter(s=>s.closed).length>1)return ask('要让哪个圈亮起来？这次请只圈一块地面。')
  const shape=loop??traces[0]
  const world:Point[]=[]
  for(const q of shape.points){
    const v=ctx.ground(q)
    if(!v||!Number.isFinite(v.x)||!Number.isFinite(v.z))return ask('有一段笔迹没有落在地面上，请换个角度再画。')
    world.push(v)
  }
  if(loop){
    const fit=circle(world)
    if(!fit||fit.area<.1)return ask('圈太窄了，请圈出一块地面。')
    if(fit.area>8||Math.abs(fit.zone.x)>40||Math.abs(fit.zone.z)>40)
      return ask('这块范围超出了场地限制，请画小一点或移近一点。')
    const edit=skill?.pattern==='field'&&!skill.spin&&!graph.behaviors?.[skill.id]
    const base=edit?{project:p,selectedId:skill.id}:followup(p,'我想要一个蓄力显示范围、击飞周围敌人的技能')!
    const key=base.selectedId
    let project=modify(base.project,key,{...fit,showRange:true,charge:true,target:'self'})
    if(edit&&/击飞|飞一点|浮空|升空/.test(t)){
      // 命中分支可能先等待再击飞，不能重复添加，也不能因已有其他效果漏掉击飞。
      const linked=new Set(graph.edges.filter(e=>e.from===key&&e.when==='contact').map(e=>e.to))
      for(const id of linked)for(const e of graph.edges)if(e.from===id)linked.add(e.to)
      if(![...linked].some(id=>graph.behaviors?.[id]?.kind==='launch'))
        project=choreograph(project,'命中后击飞1.1米',key)!.project
    }
    return keep(project,key,'area')
  }
  if(skill?.pattern==='field'||skill?.pattern==='sweep'||skill&&graph.behaviors?.[skill.id]){
    if(!fly)return ask('这是要重画范围，还是新增一条飞行路线？')
  }
  const line=route(world)
  if(!line)return ask('请从起点画到想让它飞到的地方。')
  const {goal,bend}=line,from=p.actors[0].pos
  const reach=Math.hypot(goal.x-from.x,goal.z-from.z)
  if(reach>24||Math.abs(goal.x)>40||Math.abs(goal.z)>40||Math.abs(bend)>4)
    return ask('线画得太远或太弯了，请把落点移近或把弧线画平一些。')
  const existing=skill&&!graph.behaviors?.[skill.id]&&(!skill.pattern||skill.pattern==='flight')
  if(!existing&&p.skills.length>=16)throw Error('本工程最多 16 段')
  const node=existing?skill:createBlockSkill('手绘轨迹')
  const draft=existing?p:{...p,skills:[...p.skills,node]}
  const project=modify(draft,node.id,{target:'ground',range:Math.max(node.range,Math.ceil(reach*4)/4),
    path:bend?'arc':'line',bend,...!existing&&{lift:0}})
  return keep({...project,aim:goal},node.id,'path')
}
