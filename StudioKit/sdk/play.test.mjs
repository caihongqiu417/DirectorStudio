import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createPlayRuntime} from './dist/play-runtime.js'

const read=path=>readFileSync(new URL(path,import.meta.url))
const json=path=>JSON.parse(read(path))
const input={
  npc:read('../showcase/performance.npc.json'),
  physics:read('../showcase/reopened.json'),
  skill:read('../showcase/impact.skillproject'),
  wasm:read('./dist/runtime.wasm')
}
const shot=read('../../SkillStudio/examples/01-flight.skillproject')
async function attempt({count=120,requestAt=[0],direction={x:1,z:0},height=0,distance=3,...opts}={}) {
  const sim=await createPlayRuntime({...input,...opts})
  const frames=[]
  let player={x:0,y:0,z:0},targets=[{id:sim.cast[1].id,x:distance,y:height,z:0}]
  try {
    for(let i=0;i<count;i++){
      const frame=sim.step(1/60,{player,targets,direction,cast:requestAt.includes(i)?sim.skills[0].id:undefined})
      frames.push(frame)
      player=frame.player
      targets=frame.targets
    }
    sim.reset()
    const idle=sim.step(1/60,{player,targets,direction})
    assert.ok(!idle.castId&&!idle.hits.length&&!idle.shots.length)
  } finally {sim.dispose()}
  return {index:frames.findIndex(f=>f.hits.length),hits:frames.flatMap(f=>f.hits),shots:frames.flatMap(f=>f.shots),
    player,frames,x:targets[0].x,params:sim.physics}
}

test('showcase files, authored melee release, recovery and recast',async()=>{
  const result=await attempt({count:240,requestAt:[0,150]})
  assert.equal(result.hits.length,2)
  assert.equal(result.index,20)
  assert.equal(result.frames[19].targets[0].x,3)
  assert.ok(result.frames[20].targets[0].x>3)
  assert.equal(result.frames[50].castId,null)
  assert.ok(result.player.x>1.4)
  assert.equal(result.params.damping,2.6)
  console.log('melee',result.params,result.index,result.hits.length,result.x)
})
test('wrong direction, distance and blocked closing step cannot hit',async()=>{
  for(const opts of [{direction:{x:-1,z:0}},{distance:10},{canMove:()=>false}]){
    const r=await attempt(opts)
    assert.equal(r.hits.length,0)
  }
})
test('map wall blocks Rapier displacement',async()=>{
  const result=await attempt({canMove:(from,to)=>to.x<=3.4})
  assert.equal(result.hits.length,1)
  assert.ok(result.x>3.3&&result.x<=3.4)
})
test('real ranged project shoots uphill, repeated contacts do not duplicate impulses',async()=>{
  const r=await attempt({skill:shot,height:1,direction:{x:3,y:1,z:0},count:300,requestAt:[0,150]})
  assert.ok(r.shots.some(s=>!s.tail&&s.trail.length>1&&s.y>1.2))
  assert.ok(r.hits.length>=2)
  assert.ok(r.hits.length<=6)
  assert.ok(r.x>3)
  console.log('flight',r.params,r.index,r.hits.length,r.shots.length)
})
test('rope geometry and density, rigid mass and cloth damping alter the same impact',async()=>{
  const timeline=json('../showcase/physics.take.json')
  const a=await attempt({timeline})
  timeline.systems.cloth.items[0].density=.16
  const b=await attempt({timeline})
  const c=await attempt({timeline:{...timeline,systems:{rigid:{bodies:[{id:'ball',mass:2,linearDamping:2.6}]}}}})
  const panel=json('../showcase/reopened.json')
  panel.shots[0].damping=5
  const d=await attempt({physics:panel})
  assert.ok(a.x>b.x&&b.x>c.x&&a.x>d.x)
  console.log('response',a.params,b.params,c.params,d.params)
})

const triggers=r=>r.frames.flatMap(f=>f.triggers.map(t=>t.when))
test('solid wall denies melee contact and physical response',async()=>{
  const r=await attempt({canHit:(from,to,id)=>{
    assert.equal(id,'b')
    return from.x>2||to.x<2
  }})
  assert.deepEqual(r.hits,[])
  assert.equal(r.x,3)
  assert.deepEqual(triggers(r),['start','release','miss','finish'])
})

test('a single failed path segment permanently cancels that shot, even without a trail',async()=>{
  const skill=JSON.parse(shot)
  Object.assign(skill.skills[0],{count:1,trail:0,path:'line'})
  let blocked=0
  const r=await attempt({skill,count:180,canHit:(from,to,id)=>{
    assert.equal(id,'b')
    if(!blocked&&from.x<1&&to.x>=1){
      blocked++
      return false
    }
    return true
  }})
  assert.equal(blocked,1)
  assert.ok(r.shots.length>0&&r.shots.every(s=>s.x<1))
  assert.equal(r.x,3)
  assert.deepEqual(triggers(r),['start','release','miss','finish'])
})
test('wall between the collision radius and the actor blocks through-wall damage',async()=>{
  const r=await attempt({skill:shot,count:270,canHit:(from,to)=>to.x<2.8})
  assert.equal(r.hits.length,0)
  assert.equal(r.x,3)
  assert.ok(triggers(r).includes('miss'))
})
test('contact, activation, release and finish fire at most once per cast',async()=>{
  const r=await attempt({skill:shot,count:350,requestAt:[0,150]})
  for(const serial of [1,2]){
    const events=r.frames.flatMap(f=>f.triggers).filter(t=>t.serial===serial)
    assert.deepEqual(events.map(t=>t.when),['start','release','contact','active','finish'])
    assert.equal(events[0].time,0)
    assert.equal(events.find(t=>t.when==='release').time,.8)
  }
})
test('explicit graph, outcomes, authored waits, ties, absent edges and legacy links',async()=>{
  const skill=json('../showcase/impact.skillproject')
  const [a,b,c]=skill.skills
  const resolve=async callback=>{
    const sim=await createPlayRuntime({...input,skill})
    try{callback(sim.nextSkill)}finally{sim.dispose()}
  }
  await resolve(next=>{
    assert.deepEqual(next(a.id,'finish'),{id:b.id,delay:0,when:'finish',passive:false})
    assert.equal(next(a.id,'contact'),null)
    assert.equal(next(a.id,{hit:true}).id,b.id)
    assert.equal(next(b.id,{hit:false}).id,c.id)
    assert.equal(next(c.id,'finish'),null)
  })
  skill.graph.edges=[
    {from:a.id,to:b.id,when:'contact',wait:.25,passive:false},
    {from:a.id,to:c.id,when:'miss',wait:.5,passive:true}
  ]
  await resolve(next=>{
    assert.deepEqual(next(a.id,'hit'),{id:b.id,delay:.25,when:'contact',passive:false})
    assert.equal(next(a.id,{hit:true}).id,b.id)
    assert.deepEqual(next(a.id,{hit:false}),{id:c.id,delay:.5,when:'miss',passive:true})
    assert.equal(next(a.id,'finish'),null)
  })
  skill.graph.edges[1].when='active'
  await resolve(next=>assert.equal(next(a.id,{hit:true,active:true}).id,c.id))
  skill.graph.edges[0].when='release'
  skill.graph.edges[1].when='release'
  skill.graph.edges[1].wait=.05
  await resolve(next=>assert.equal(next(a.id,'release').id,c.id))
  skill.graph.edges[1].wait=.25
  await resolve(next=>assert.equal(next(a.id,'release').id,b.id))
  a.link={next:c.id,when:'finish',wait:.3,passive:false}
  skill.graph.edges=[]
  await resolve(next=>assert.equal(next(a.id,'finish'),null))
  delete skill.graph
  await resolve(next=>assert.equal(next(a.id,'finish').id,c.id))
})
