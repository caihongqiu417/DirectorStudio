import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {drawChange,type Stroke} from '../sdk/drawing.js'
import {choreograph} from '../sdk/choreography.js'
import {followup} from '../sdk/followup.js'
import {Session,changes,emptyProject,projectSchema,pt,type Project} from '../sdk/document.js'
import {buildSequence} from '../sdk/kit.js'
import {exportPack,readPack} from '../sdk/pack.js'
import {createRuntime} from '../sdk/runtime.js'

const bytes=await readFile(new URL('../public/runtime.wasm',import.meta.url))
const runtime=await createRuntime(bytes)
const xy=(x:number,y:number)=>({x,y})
const screen=(x:number,z:number)=>xy(.5+x/(18+z),.55+z/(12+z))
const ctx={time:0,caster:screen(-3.1,0),ground:({x,y}:ReturnType<typeof xy>)=>{
  const z=12*(y-.55)/(1-(y-.55))
  return pt((x-.5)*(18+z),z)
}}
function loop(x:number,y:number,r:number,n=64,project=xy):Stroke{
  return {points:Array.from({length:n+1},(_,i)=>project(
    x+r*Math.cos(2*Math.PI*i/n),y+r*Math.sin(2*Math.PI*i/n)))}
}
const groundRing=(r:number,n=64)=>loop(2,0,r,n,screen)
const first='蓄力的时候就亮这块，蓄完让里面的人飞一点'
const preview=(p:Project)=>buildSequence(runtime,p.skills,p.skills[0].id,p.actors,(_s,_at,actors)=>({
  aim:p.aim,origins:[{...actors[0].pos,y:1}]
}),p.graph?.edges,p.graph?.behaviors)

test('透视地圈 → 缩小圈 → 蓄力太久了，候选可取消、撤销、存档后继续画',async()=>{
  const blank=emptyProject()
  const session=new Session(blank)
  const ring=groundRing(2.6)
  const {project:p,selectedId:id}=drawChange(blank,undefined,[ring],first,ctx)
  assert.equal(blank.skills.length,0)
  assert.equal(p.skills.length,2)
  const [s,up]=p.skills
  assert.equal(id,s.id)
  assert.deepEqual([s.zone,s.area,s.showRange,s.pattern,s.target,s.effect],[pt(2,0),2.6,true,'field','self','none'])
  assert.equal(p.graph!.behaviors![up.id].kind,'launch')
  assert.deepEqual(p.ink,[{skillId:id,part:'area',time:0,strokes:[ring]}])
  session.propose(p)
  session.accept()
  const redraw=drawChange(session.current,up.id,[groundRing(1.2,512)],'',{...ctx,time:.63})
  assert.equal(redraw.selectedId,id)
  const small=redraw.project
  assert.equal(small.skills[0].area,1.2)
  assert.deepEqual(small.skills[0].zone,s.zone)
  assert.deepEqual(small.graph,p.graph)
  assert.equal(small.ink!.length,1)
  assert.equal(small.ink![0].time,.63)
  assert.equal(small.ink![0].strokes[0].points.length,128)
  session.propose(small)
  session.cancel()
  assert.deepEqual(session.current,p)
  session.propose(small)
  session.accept()
  const fast=drawChange(session.current,id,[],'蓄力太久了',ctx).project
  assert.deepEqual(changes(small.skills[0],fast.skills[0]),['release'])
  assert.deepEqual(fast.ink,small.ink)
  assert.deepEqual(fast.graph,small.graph)
  session.propose(fast)
  session.accept()
  session.undo()
  assert.deepEqual(session.current,small)
  session.redo()
  const file=projectSchema.parse(JSON.parse(JSON.stringify(session.current)))
  const {project:opened}=await readPack(await exportPack(file,bytes),bytes)
  assert.deepEqual(opened,fast)
  const final=drawChange(opened,id,[groundRing(.9)],'改成这块范围',ctx).project
  assert.equal(final.skills[0].area,.9)
  assert.equal(final.skills[0].release,fast.skills[0].release)
})

test('用投影后的世界圆心判定实际目标，重画后外圈不再击飞，换位重放',()=>{
  const a=drawChange(emptyProject(),undefined,[groundRing(2.6)],first,ctx)
  const b=drawChange(a.project,a.selectedId,[groundRing(1.2)],'改成小圈',ctx)
  const big=preview(a.project),small=preview(b.project)
  assert.deepEqual(big.casts[1]?.targets,[2,3])
  assert.deepEqual(small.casts[1]?.targets,[2])
  assert.equal(small.sample(1.8).motion[2].pos.y,0)
  assert.ok(small.sample(1.8).motion[1].pos.y>0)
  const swapped=structuredClone(b.project)
  const [caster,one,two]=swapped.actors
  caster.pos=pt(5,5)
  ;[one.pos,two.pos]=[two.pos,one.pos]
  assert.deepEqual(preview(swapped).casts[1]?.targets,[3])
  two.immune=true
  assert.equal(preview(swapped).casts.length,1)
})

test('圈角色转动 → 加快 → 圈住可见物并延长轮廓，只增大该阶段的可见物',()=>{
  const pose={caster:xy(.39,.47),tip:xy(.67,.47),time:.9,ground:()=>null}
  const circle=loop(.39,.47,.12)
  const {project:p,selectedId:id}=drawChange(emptyProject(),undefined,[circle],'我想这么转',pose)
  assert.equal(p.skills[0].spin,1)
  assert.equal(p.ink![0].part,'spin')
  const fast=followup(p,'想要速度更快',id)!.project
  const hit=loop(.67,.47,.04),long={points:[xy(.66,.47),xy(.88,.47)]}
  const big=drawChange(fast,id,[hit,long],'这把再大点',pose).project
  assert.deepEqual(changes(fast.skills[0],big.skills[0]),['propScale'])
  assert.equal(big.skills[0].spin,1.5)
  assert.equal(big.skills[0].propScale,1.75)
  assert.deepEqual(big.ink![0],p.ink![0])
  assert.deepEqual(big.ink![1],{skillId:id,time:.9,part:'prop',strokes:[hit,long]})
  const edited=drawChange(big,id,[hit],'',pose).project
  assert.equal(edited.ink!.length,2)
  assert.equal(edited.ink![1].strokes.length,1)
  assert.deepEqual(changes(big.skills[0],edited.skills[0]),['propScale'])
  const other=drawChange(edited,undefined,[groundRing(1)],first,ctx).project
  assert.deepEqual(other.ink!.slice(0,2),edited.ink)
  assert.equal(other.ink!.at(-1)!.skillId,other.skills[1].id)
  const implied=drawChange(emptyProject(),undefined,[circle],'',pose)
  assert.equal(implied.project.skills[0].spin,1)
  const sparse=drawChange(fast,id,[{points:[xy(.5,.47),xy(.81,.47)]}],'',pose)
  assert.equal(sparse.project.skills[0].propScale,1.5)
  assert.deepEqual(changes(fast.skills[0],sparse.project.skills[0]),['propScale'])
})

test('只画一条线生成可调弧线，镜像为反向侧偏，直线重画保留 ID 与其他属性',()=>{
  const blank=emptyProject()
  blank.actors=[{...blank.actors[0],pos:pt(0,0)}]
  const path=(x:number)=>({points:[screen(0,0),screen(x,3),screen(0,6)]})
  for(const x of [1.2,-1.2]){
    const {project:p,selectedId:id}=drawChange(blank,undefined,[path(x)],'',ctx)
    const s=p.skills[0]
    assert.deepEqual([s.path,s.target,s.bend,p.aim],['arc','ground',x,pt(0,6)])
    assert.equal(p.ink![0].part,'path')
    const middle=runtime.sample(s,p.actors,s.release+3/s.speed,pt(0,0),p.aim)
    assert.ok(Math.abs(middle.shots[0].pos.x-x)<1e-7)
    const straight=drawChange(p,id,[path(0)],'沿着这条线飞',ctx).project
    assert.deepEqual(straight.skills[0],{...s,path:'line',bend:0})
    assert.equal(straight.ink!.length,1)
    assert.equal(straight.skills[0].id,id)
  }
})

test('圈选落空、投影失败与锁都不改变工程，笔迹独立拷贝',()=>{
  const blank=emptyProject(),ring=groundRing(1.4)
  const failed=drawChange(blank,undefined,[ring],first,{...ctx,ground:()=>null})
  assert.equal(failed.project,blank)
  assert.ok(failed.question)
  const out=drawChange(blank,undefined,[{points:[xy(.1,.2),xy(1.01,.2)]}],'',ctx)
  assert.equal(out.project,blank)
  const {project:p,selectedId:id}=drawChange(blank,undefined,[ring],first,ctx)
  ring.points[0].x=0
  assert.notEqual(p.ink![0].strokes[0].points[0].x,0)
  p.locks.push({id,part:'impact'})
  const before=structuredClone(p)
  assert.throws(()=>drawChange(p,id,[groundRing(1)],'',ctx),/锁定/)
  assert.deepEqual(p,before)
})

test('多块地面提示选区，重画带等待或其他效果的既有法阵不重复添加击飞',()=>{
  const blank=emptyProject(),two=[groundRing(1),loop(-2,2,.65,48,screen)]
  const question=drawChange(blank,undefined,two,first,ctx)
  assert.equal(question.project,blank)
  assert.match(question.question!,/哪个圈/)
  for(const child of ['等待半秒再击飞1米','加护盾']){
    const {project:p,selectedId:id}=choreograph(blank,'蓄力脚下法阵，命中后'+child)!
    const q=drawChange(p,id,[groundRing(1)],first,ctx).project
    const kinds=Object.values(q.graph!.behaviors!).map(b=>b.kind)
    assert.equal(kinds.filter(k=>k==='launch').length,1)
    assert.equal(kinds[0],child.startsWith('等待')?'delay':'shield')
    assert.deepEqual(q.skills.slice(1,p.skills.length),p.skills.slice(1))
  }
})
