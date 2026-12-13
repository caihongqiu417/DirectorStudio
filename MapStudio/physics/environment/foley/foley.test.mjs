import assert from 'node:assert/strict'
import test from 'node:test'
import {createFoley} from './index.mjs'

const dt=1/60
const hero={id:'a',x:0,y:0,z:0,grounded:true,feet:null}
const run=(model,options={})=>model.step(dt,{actors:[hero],...options}).cues
function track(hz,speed,surface=()=>({material:'soil'})){
  const f=createFoley({surface})
  const cues=[]
  for(let i=0;i<=hz*5;i++){
    const frame=f.step(1/hz,{actors:[{...hero,z:speed*i/hz,vz:speed}]})
    for(const cue of frame.cues)cues.push({...cue,time:i/hz})
  }
  return cues
}

test('travel drives cadence across 30/60/120 Hz and idle has no footsteps',()=>{
  const counts=[30,60,120].map(hz=>track(hz,1.41).length)
  assert.deepEqual(counts,[10,10,10])
  assert.equal(track(60,0).length,0)
  assert.ok(track(60,4.6).length>counts[0])
  const f=createFoley()
  run(f)
  assert.deepEqual(run(f,{actors:[{...hero,x:22,vx:6}]}),[])
  for(let i=0;i<90;i++)assert.deepEqual(run(f,{actors:[{...hero,x:22,vx:6}]}),[])
})
test('foot plant probes the planted side, not root',()=>{
  const f=createFoley({surface:x=>({material:x<0?'wood':'stone'})})
  run(f,{actors:[{...hero,feet:[{x:-.1,y:.24,z:0}]}]})
  const q=run(f,{actors:[{...hero,x:.03,feet:[{x:-.1,y:.01,z:0}]}]})
  assert.equal(q.length,1);assert.equal(q[0].material,'wood')
})
test('only one heel transient when animation and physics report the same contact',()=>{
  const f=createFoley()
  run(f)
  const step={type:'step',actorId:'a'}
  const q=run(f,{actors:[{...hero,z:.34}],events:[step,step]})
  assert.equal(q.length,1)
  assert.equal(run(f,{events:[step]}).length,0)
})
test('jump, flight, landing, no midair steps',()=>{
  const f=createFoley()
  run(f)
  const q=[]
  for(let i=1;i<=60;i++){
    const t=i/60
    q.push(...run(f,{actors:[{...hero,x:2*t,y:4.9*t*(1-t),vy:4.9*(1-2*t),grounded:i===60}]}))
  }
  assert.deepEqual(q.map(c=>c.type),['jump','land'])
  assert.ok(q[1].gain>q[0].gain)
})
test('world water level zero, dry deck and splash plus landing coalescence',()=>{
  for(const [height,water,expected] of [[-.15,0,2],[.7,0,1],[.1,null,1],[3,{y:3.25},2],[1,{depth:.19},2]]){
    const f=createFoley({surface:()=>({height,water})})
    const q=run(f,{actors:[{...hero,y:height}],events:[{type:'step'}]})
    assert.equal(q.length,expected)
    if(expected===2)assert.equal(q[1].type,'splash')
  }
  const f=createFoley()
  const q=run(f,{events:[{type:'splash'},{type:'land'},{type:'step'}]})
  assert.deepEqual(q.map(c=>c.type),['land','splash'])
})
test('plant density brushes independently of leaf footsteps',()=>{
  const q=track(60,1.6,()=>({material:'leaves',vegetation:.82}))
  assert.ok(q.some(x=>x.material==='leaves'&&x.type==='step'))
  assert.ok(q.some(x=>x.type==='brush'))
  assert.ok(!track(60,2).some(x=>x.type==='brush'))
})
test('obstacles soften transients, camera reversal swaps channels, distance rolls off',()=>{
  const cue=(x,wall=false,yaw=0)=>run(createFoley({surface:u=>({height:wall&&Math.abs(u-2)<.5?2:0})}),
    {listener:{x:0,y:1.48,z:0,yaw},hits:[{id:'h',x,z:0,y:1}]})[0]
  const a=cue(4),b=cue(4,true)
  assert.ok(a.gain>2*b.gain&&a.cutoff>5*b.cutoff)
  assert.ok(a.pan*cue(4,false,Math.PI).pan<0)
  assert.ok(cue(1).gain>a.gain&&a.gain>cue(12).gain)
  assert.equal(cue(100),undefined)
})
test('reset replay, active hit deduplication, limits, live rule replacement',()=>{
  const f=createFoley({surface:()=>({material:'resin'})})
  const hits=[{id:1,x:0,y:1,z:-.4,strength:1.7}]
  const first=run(f,{hits})
  assert.equal(first.length,1)
  assert.equal(run(f,{hits}).length,0)
  run(f);assert.equal(run(f,{hits}).length,1)
  f.reset();assert.deepEqual(run(f,{hits}),first)
  f.setRules({impacts:0,materials:{resin:'wood'},rain:0})
  const v=f.step(dt,{actors:[hero],events:[{type:'step'}],hits,weather:{rain:.8},wind:{x:6}})
  assert.equal(v.cues.length,1);assert.equal(v.cues[0].material,'wood')
  assert.ok(v.wind>0);assert.equal(v.rain,0)
  f.setRules({impacts:1})
  assert.equal(run(f,{hits:Array.from({length:1000},(_,id)=>({id,x:0,z:1}))}).length,24)
})

test('jump onset immediately after a step survives contact coalescing',()=>{
  const f=createFoley()
  assert.equal(run(f,{events:[{type:'step'}]})[0].type,'step')
  const q=run(f,{actors:[{...hero,grounded:false,y:.1,vy:3.2}]})
  assert.deepEqual(q.map(c=>c.type),['jump'])
})
test('an actor on a second surface does not change the player contact',()=>{
  const f=createFoley({surface:x=>({material:x<1?'sand':'slate'})})
  const q=run(f,{actors:[hero,{...hero,id:'b',x:3}],
    events:[{type:'step',actorId:'a'},{type:'step',actorId:'b'}]})
  assert.deepEqual(q.map(c=>[c.actorId,c.material]),[['a','sand'],['b','stone']])
})
