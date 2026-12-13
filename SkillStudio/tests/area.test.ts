import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {actorAt,createSkill,emptyProject,pt,timeline} from '../sdk/document.js'
import {buildSequence} from '../sdk/kit.js'
import {createRuntime} from '../sdk/runtime.js'
import type {Entity,Point,Skill} from '../sdk/model.js'

const runtime=await createRuntime(await readFile(new URL('../public/runtime.wasm',import.meta.url)))
const caster=actorAt(1,'astral',0,0,0)
const opponent=(id:number,x:number,z:number)=>actorAt(id,'ranger',1,x,z)
const front=opponent(2,0,2),rear=opponent(3,0,-2)
const hand={x:1.2,y:1.7,z:-.6},forward=pt(0,5)
const pulse:Skill={...createSkill('光弧','a'),pattern:'sweep',target:'self',path:'line',
  count:1,release:.5,interval:.25,area:2.6,effect:'freeze',duration:1}
const frame=(targets:Entity[],patch:Partial<Skill>={},aim:Point=forward,time=.5)=>
  runtime.sample({...pulse,...patch},[caster,...targets],time,hand,aim)
const near=(a:number,b:number)=>assert.ok(Math.abs(a-b)<1e-8,a+' != '+b)

test('新建工程更换默认演员，保留原站位和自选角色入口',()=>{
  const p=emptyProject()
  assert.deepEqual(p.actors.map(a=>a.rig),['astral','ranger','ember'])
  assert.deepEqual(p.actors.map(a=>a.pos),[pt(-3.1,0),pt(1.8,.85),pt(3.55,-1.55)])
  assert.deepEqual(emptyProject(['custom']).actors.map(a=>a.rig),['custom','custom','custom'])
})

test('光弧和法阵在 24、30、60 fps 逐帧按秒触发，免受渲染帧率和回拖顺序影响',()=>{
  for(const pattern of ['sweep','field'] as const){
    const skill={...pulse,pattern,count:3,stacks:2}
    const actors=[caster,{...front,velocity:pt(.2,0)}]
    const sample=(t:number)=>runtime.sample(skill,actors,t,hand,forward)
    const {span,last}=timeline(skill,actors,forward)
    assert.equal(last,1)
    assert.ok(span>=last+1.2)
    for(const fps of [24,30,60]){
      for(let i=0;i<=Math.ceil(span*fps);i++){
        const t=i/fps,f=sample(t)
        assert.deepEqual([f.shots,f.tails],[[],[]])
        const expected=[.5,.75,1].filter(v=>v<=t)
        assert.deepEqual(f.contacts.map(x=>x.time),expected)
        assert.deepEqual(f.contacts.map(x=>x.shot),expected.map((_,index)=>index))
        assert.ok(f.contacts.every(x=>x.target===front.id))
        const active=t>=.75&&t<2
        assert.equal(f.statuses.length,t>=.5&&t<2?1:0)
        if(f.statuses.length){
          const state=f.statuses[0]
          assert.equal(state.active,active)
          assert.equal(state.stacks,active?2:1)
          assert.equal(state.start,active?.75:.5)
          assert.equal(state.end,expected.at(-1)!+1)
        }
        const motion=f.motion![1]
        near(motion.velocity.x,active?0:.2)
        near(motion.pos.x,.2*(Math.min(t,.75)-.5+Math.max(0,t-2)))
      }
    }
    const fixed=sample(.75)
    sample(span)
    sample(.49)
    assert.deepEqual(sample(.75),fixed)
  }
})

test('160 度扇区面向瞄准点，朝向反转和原地瞄准，圆形法阵覆盖背面',()=>{
  const polar=(id:number,degrees:number)=>{
    const a=degrees*Math.PI/180
    return opponent(id,2*Math.sin(a),2*Math.cos(a))
  }
  const targets=[front,rear,polar(4,79.99),polar(5,-79.99),polar(6,80.01),polar(7,-80.01)]
  const hits=(aim:Point)=>frame(targets,{},aim).contacts.map(c=>c.target)
  assert.deepEqual(hits(forward),[2,4,5])
  assert.deepEqual(hits(pt(0,-5)),[3])
  assert.deepEqual(hits({x:0,y:13,z:0}),[2,4,5])
  assert.deepEqual(hits(pt(4,0)),[4,6])
  const circle=frame(targets,{pattern:'field'},pt(-5,0))
  assert.deepEqual(circle.contacts.map(c=>c.target),[2,3,4,5,6,7])
  assert.equal(circle.contacts.filter(c=>!c.secondary).length,1)
})

test('脚底距离包含角色半径，排除高度不重合者、队友与本人，免疫仍计接触',()=>{
  const ally=actorAt(5,'ember',0,0,1)
  const immune={...opponent(4,0,.7),immune:true}
  const high={...opponent(6,0,.8),pos:{x:0,y:caster.height+.01,z:.8}}
  const low={...opponent(7,0,.8),pos:{x:0,y:-1.71,z:.8}}
  const targets=[immune,opponent(9,0,3.0001),opponent(2,0,3),ally,high,low]
  const f=frame(targets,{radius:1.8,range:1})
  assert.deepEqual(f.contacts.map(c=>[c.target,c.immune,c.secondary]),[[2,false,true],[4,true,false]])
  assert.deepEqual(f.statuses.map(s=>s.target),[2])
  const missed=frame([rear,ally])
  assert.deepEqual(missed.contacts.map(c=>[c.target,c.pos]),[[-1,caster.pos]])
  assert.deepEqual(missed.statuses,[])
})

test('换位后重新判定，每次以移动施法者脚底为中心，挂点不改变扇区',()=>{
  const moving={...caster,velocity:pt(2,0)}
  const enemy=opponent(8,3.1,1)
  const skill={...pulse,count:2,interval:.5}
  const aim=pt(0,1)
  const sample=(target:Entity,origins?:Point[])=>runtime.sample(skill,[moving,target],1,hand,aim,origins)
  const f=sample(enemy,[hand,{x:-8,y:4,z:1}])
  assert.deepEqual(f,sample(enemy))
  assert.deepEqual(f.contacts.map(c=>[c.shot,c.time,c.target]),[[0,.5,-1],[1,1,8]])
  assert.deepEqual(f.contacts[0].pos,caster.pos)
  assert.equal(f.statuses[0].start,1)
  assert.deepEqual(sample({...enemy,velocity:pt(0,-6)}).contacts.map(c=>c.target),[-1,-1])
  assert.deepEqual(sample({...enemy,pos:pt(0,-1)}).contacts[1].pos,pt(1,0))
})

test('自身加速只施加给本人，纯视觉与满员并发均不产生伤害数据',()=>{
  const entities=[{...caster,velocity:pt(1,0),health:90},{...front,health:80}]
  const original=structuredClone(entities)
  const buff=runtime.sample({...pulse,pattern:'field',effect:'haste'},entities,1,hand,forward)
  assert.deepEqual(buff.contacts.map(c=>c.target),[caster.id])
  assert.deepEqual(buff.statuses.map(c=>c.effect),['haste'])
  near(buff.motion![0].pos.x,.75)
  near(buff.motion![0].velocity.x,1.5)
  assert.deepEqual(entities,original)
  const group=Array.from({length:63},(_,i)=>opponent(i+2,0,1))
  const f=frame(group,{count:32,interval:0,effect:'none'})
  assert.equal(f.contacts.length,32*63)
  assert.equal(new Set(f.contacts.map(c=>c.shot+'-'+c.target)).size,32*63)
  assert.deepEqual(f.statuses,[])
  for(const sample of [f,buff])assert.doesNotMatch(JSON.stringify(sample),/"(?:damage|hp|health)"\s*:/i)
})

test('连招区分命中、达到层数和落空，挂点距离不能延后近身落空触发',()=>{
  const follow:Skill={...pulse,id:'b',pattern:'field',effect:'haste',duration:3}
  const run=(target:Entity,when:NonNullable<Skill['link']>['when'],passive=true)=>{
    const skill:Skill={...pulse,count:3,stacks:2,link:{next:'b',when,wait:.125,passive}}
    return buildSequence(runtime,[skill,follow],'a',[caster,target],s=>({
      aim:forward,origins:s.id==='a'?[hand,pt(0,-2),pt(10,2)]:[hand]}))
  }
  assert.equal(run(front,'contact').casts[1].start,.625)
  const active=run(front,'active')
  assert.equal(active.casts[1].start,.875)
  assert.equal(active.casts[1].passive,true)
  assert.deepEqual(active.sample(1.5).statuses.map(s=>[s.target,s.effect]),[[2,'freeze'],[1,'haste']])
  assert.ok(active.span>=.875+follow.release+follow.duration+.35)
  assert.equal(run(front,'miss').casts.length,1)
  assert.equal(run(rear,'contact').casts.length,1)
  assert.equal(run({...front,immune:true},'active').casts.length,1)
  assert.equal(run({...front,immune:true},'contact').casts.length,1)
  assert.equal(run(rear,'miss').casts[1].start,1.125)
  assert.equal(run({...front,immune:true},'miss').casts[1].start,1.125)
})
