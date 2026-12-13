import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {
  Session,actorAt,attachNode,buildSequence,chainTime,createRuntime,createSkill,createStrike,
  emptyProject,graphOf,projectSchema,pt,type Behavior,type GraphEdge,type Skill
} from '../sdk/index.js'

const runtime=await createRuntime(await readFile(new URL('../public/runtime.wasm',import.meta.url)))
const skill=(id:string,patch:Partial<Skill>={}):Skill=>({
  ...createSkill(id,id),pattern:'sweep',action:'sweep',target:'self',area:1.8,
  release:.8,recovery:.6,count:1,interval:.5,effect:'none',...patch
})
const edge=(from:string,to:string,when:GraphEdge['when']='start',wait=0,passive=true):GraphEdge=>
  ({from,to,when,wait,passive})
const shield:Behavior={kind:'shield',duration:1}
const dash:Behavior={kind:'dash',duration:.5,distance:3,height:0}
function play(skills:Skill[],edges:GraphEdge[],behaviors:Record<string,Behavior>,enemyZ=4.5){
  const bound:string[]=[]
  const seq=buildSequence(runtime,skills,skills[0].id,
    [actorAt(1,'astral',0,0,0),actorAt(2,'ranger',1,0,enemyZ)],(s,_start,actors)=>{
      bound.push(s.id)
      const {x,y,z}=actors[0].pos
      return {origins:behaviors[s.id]?[]:[{x,y:y+1,z:z+.25}],aim:pt(0,10)}
    },edges,behaviors)
  assert.equal(bound.length,seq.casts.length)
  assert.equal(new Set(bound).size,bound.length)
  return {...seq,bound,order:seq.casts.map(c=>[c.skill.id,c.start])}
}

test('图上起势分支可撤销并重开，非近战默认并行，保留旧单线的五种条件',()=>{
  const p={...emptyProject(),skills:[skill('a'),skill('b')]}
  const session=new Session(p)
  const q=attachNode(p,'a','start','b',{wait:6/p.fps})
  const r=attachNode(q,'a','start',{skill:{...createStrike('basic'),id:'c'}})
  session.propose(attachNode(r,'a','start',{skill:skill('d')},{passive:false}))
  session.accept()
  session.undo()
  assert.deepEqual(session.current,p)
  session.redo()
  const restored=projectSchema.parse(JSON.parse(JSON.stringify(session.current)))
  assert.deepEqual(graphOf(restored).edges,[
    edge('a','b','start',.2),edge('a','c','start',0,false),edge('a','d','start',0,false)
  ])
  assert.throws(()=>attachNode(p,'a','start','b',{wait:-.01}),/等待时间/)
  assert.throws(()=>attachNode(q,'b','start','a'),/循环/)
  assert.equal(projectSchema.safeParse({...p,skills:[{...skill('a'),
    link:{next:'b',when:'start',wait:0,passive:true}},skill('b')]}).success,false)
})

test('第 6 帧前冲改变第 24 帧的出手和命中，改成出手时再冲或换远目标就落空',()=>{
  const skills=['wind','step','hit','miss'].map(id=>skill(id))
  const run=(when:GraphEdge['when'],z:number)=>play(skills,[
    edge('wind','step',when,6/30),edge('wind','hit','contact'),edge('wind','miss','miss')
  ],{step:dash,hit:shield,miss:shield},z)
  const hit=run('start',4.5)
  assert.deepEqual(hit.order,[['wind',0],['step',.2],['hit',.8]])
  assert.deepEqual(hit.bound,['step','wind','hit'])
  const first=hit.casts[0],middle=hit.sample(.45)
  assert.equal(middle.actor,first)
  assert.equal(middle.motion[0].pos.z,1.5)
  assert.equal(first.actors[0].pos.z,3)
  assert.deepEqual(first.actors[0].pos,hit.sample(.8).motion[0].pos)
  assert.equal(first.origins[0].z,3.25)
  assert.deepEqual(hit.sample(23/30).contacts,[])
  assert.equal(hit.sample(24/30).contacts[0].target,2)
  assert.deepEqual(hit.sample(.45),middle)
  const late=run('release',4.5)
  assert.deepEqual(late.order,[['wind',0],['miss',.8],['step',1]])
  assert.equal(late.casts[0].origins[0].z,.25)
  assert.deepEqual(run('start',8).order,[['wind',0],['step',.2],['miss',.8]])
})

test('人在前冲半途出手，挂点、速度和命中都按这一刻求值',()=>{
  const q=play([skill('wind'),skill('step')],[edge('wind','step','start',.55)],{step:dash},3)
  const cast=q.casts[0],release=q.sample(.8)
  assert.equal(cast.actors[0].pos.z,1.5)
  assert.equal(cast.origins[0].z,1.75)
  assert.ok(cast.actors[0].velocity.z>0)
  assert.deepEqual(cast.actors[0].velocity,release.motion[0].velocity)
  assert.equal(release.contacts[0].target,2)
  assert.equal(q.sample(1.05).motion[0].pos.z,3)
})

test('先亮盾再闪现，远程首发从新的挂点飞出，延迟的起势分支不继承将来的命中',()=>{
  const bolt=skill('bolt',{action:'cast',pattern:'flight',path:'line',target:'enemy',speed:5,area:0})
  const q=play([bolt,skill('guard'),skill('warp'),skill('push'),skill('impact')],[
    edge('bolt','guard'),edge('guard','warp','start',.25),edge('bolt','push','start',2),
    edge('bolt','impact','contact')
  ],{guard:shield,warp:{...dash,kind:'blink'},push:{kind:'push',distance:2,duration:.5,height:0},impact:shield},6)
  assert.deepEqual(q.sample(0).layers.map(l=>l.cast.skill.id),['bolt','guard'])
  assert.equal(q.sample(.7).motion[0].pos.z,0)
  assert.equal(q.sample(.75).motion[0].pos.z,3)
  const cast=q.casts[0],contact=cast.contacts[0]
  assert.deepEqual(q.sample(.8).layers[0].frame.shots[0].pos,{x:0,y:1,z:3.25})
  assert.equal(contact.target,2)
  assert.ok(contact.time>.8&&contact.time<1.4)
  assert.deepEqual(q.order,[['bolt',0],['guard',0],['warp',.25],['impact',contact.time],['push',2]])
  assert.deepEqual(q.casts.at(-1)?.targets,[])
  assert.equal(q.sample(2.5).motion[1].pos.z,6)
})

test('主动接招等待占用，子分支以实际获准起势为准，被控制打断的分支不能启动子节点',()=>{
  const next={...createStrike('basic'),id:'next'}
  const run=(root:Skill)=>play([root,next,skill('child'),skill('echo',{release:.25})],[
    edge('root','next','start',0,false),edge('next','child','start',.125),edge('root','echo','start',.25)
  ],{child:shield})
  const root=skill('root'),at=chainTime(root,next)
  const normal=run(root)
  assert.deepEqual(normal.order,[['root',0],['echo',.25],['next',at],['child',at+.125]])
  assert.equal(normal.sample(.6).actor,normal.casts[0])
  assert.equal(normal.sample(at).actor,normal.casts[2])
  const blocked=run({...root,pattern:'flight',action:'cast',target:'self',effect:'freeze'})
  assert.equal(blocked.reason,'冰冻中')
  assert.deepEqual(blocked.order,[['root',0],['echo',.25]])
})

test('起势与出手同秒按原边序执行，后续范围脉冲不重复起势或提前报落空',()=>{
  const q=play([skill('zone',{pattern:'field',count:3,release:.5,effect:'freeze'}),
    ...['first','second','step','hit','miss','frozen'].map(id=>skill(id))],[
    edge('zone','first','release'),edge('zone','second','start',.5),edge('zone','step','start',.5),
    edge('zone','hit','contact'),edge('zone','miss','miss'),edge('zone','frozen','active')
  ],{first:shield,second:shield,step:dash,hit:shield,miss:shield,frozen:shield})
  assert.deepEqual(q.order,[['zone',0],['first',.5],['second',.5],['step',.5],['hit',1],['frozen',1]])
  assert.deepEqual(q.sample(1.5).contacts.map(c=>[c.shot,c.target]),[[0,-1],[1,2],[2,2]])
})

test('旧图同秒触发时保留先出手的分支优先',()=>{
  const old=play([skill('timer'),skill('slow',{release:.75}),skill('fast',{release:.25}),
    skill('slowNext'),skill('fastNext')],[
    edge('timer','slow','release'),edge('timer','fast','release'),
    edge('slow','slowNext','release'),edge('fast','fastNext','release',.5)
  ],{timer:{kind:'delay',duration:1},slowNext:shield,fastNext:shield})
  assert.deepEqual(old.order,[['timer',0],['slow',0],['fast',0],['fastNext',.75],['slowNext',.75]])
})

test('跨层按帧等待不会晚一帧',()=>{
  for(const fps of [24,30,60]){
    const q=play([skill('root'),skill('timer'),skill('guard')],[
      edge('root','timer','start',3/fps),edge('timer','guard','start',6/fps)
    ],{timer:{kind:'delay',duration:.25},guard:shield})
    const visible=(frame:number)=>q.sample(frame/fps).layers.some(l=>l.cast.skill.id==='guard')
    assert.equal(visible(8),false)
    assert.equal(visible(9),true)
  }
})
