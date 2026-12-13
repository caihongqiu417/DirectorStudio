import test from 'node:test'
import assert from 'node:assert/strict'
import {createTransfer} from './transfer.mjs'
import {createSystem} from './index.mjs'

const p={id:'sole',actor:'lead',joint:'heel',toe:'tip',radius:.07,load:350}
const receiver={id:'floor',bounds:[.1,-1,1.2,1],y:0}
const wet={id:'film',sources:['liquid'],targets:['floor'],halfLife:1,deposit:.5}
const mud={id:'sediment',sources:['earth'],targets:['floor'],wash:['liquid'],halfLife:5}
const surfaces=[
  {id:'liquid',kind:'water',bounds:[-.9,-1,-.1,1],y:.18,depth:.22,cell:.05},
  {id:'earth',kind:'soil',bounds:[-2,-1,-1.1,1],y:0,cell:.03}
]
const cfg={probes:[p],media:[wet,mud],receivers:[receiver]}
const near=(a,b,e=1e-8)=>assert.ok(Math.abs(a-b)<e,a+' vs '+b)
const input=(tick,x,y=.07,z=0,dt=1/24)=>({tick,dt,actors:[{id:'lead',joints:{heel:[x,y,z],tip:[x+.14,y,z]}}]})
function setup(config=cfg) {
  const env=createSystem({surfaces,probes:config.probes}), transfer=createTransfer(config)
  const run=frame=>transfer.step(frame,env.step(frame).channels.environment)
  return {run,env,transfer}
}

test('collect, lift, print, hold, lift and print again without stationary stacking',()=>{
  const {run}=setup()
  let film
  for(let i=0;i<12;i++) film=run(input(i,-.4))
  assert.ok(film.carried[0].amount>.95)
  assert.equal(run(input(12,.2,.25)).deposits.length,0)
  const a=run(input(13,.3))
  assert.equal(a.marks.length,1)
  near(a.marks[0].position[0],.3)
  near(a.marks[0].end[0],.44)
  near(a.marks[0].amount,a.carried[0].amount)
  const b=run(input(14,.3,.07,0,1))
  assert.equal(b.deposits.length,0)
  near(b.marks[0].amount*2,a.marks[0].amount)
  run(input(15,.3,.19))
  const c=run(input(16,.3))
  assert.equal(c.deposits.length,1)
  assert.ok(c.deposits[0].amount<a.deposits[0].amount)
  const d=run(input(17,.46))
  assert.equal(d.deposits.length,1)
  assert.equal(d.marks.length,3)
})

test('wash removes soil carried from a pressure-sampled source, leaves earlier marks in world space',()=>{
  const {run,env,transfer}=setup()
  const frame=input(0,-1.6), sample=env.step(frame).channels.environment
  const gain=sample.contacts.find(c=>c.surface==='earth').strength*12
  const loss=gain+Math.LN2/7
  let out=transfer.step(frame,sample)
  for(let i=1;i<12;i++) out=run(input(i,-1.6))
  near(out.carried.find(c=>c.medium===mud.id).amount,gain/loss*(1-Math.exp(-loss*.5)))
  const before=run(input(12,.5))
  assert.equal(before.deposits[0].medium,mud.id)
  for(let i=13;i<37;i++) out=run(input(i,-.4))
  assert.equal(out.carried.length,1)
  assert.equal(out.carried[0].medium,wet.id)
  const after=run(input(37,.6))
  assert.deepEqual(after.deposits.map(m=>m.medium),[wet.id])
  assert.deepEqual(after.marks[0].position,before.marks[0].position)
  assert.ok(after.marks[0].amount<before.marks[0].amount)
})

test('rewind, edit and undo recover the same state with detached outputs',()=>{
  const {run,env,transfer}=setup()
  run(input(0,-.5))
  const checkpoint=()=>JSON.parse(JSON.stringify([env.snapshot(),transfer.snapshot()]))
  const saved=checkpoint()
  const restore=()=>{env.restore(saved[0]);transfer.restore(saved[1])}
  const expected=run(input(1,.4))
  const good=checkpoint()
  restore()
  assert.equal(run(input(1,.4,.07,.75)).marks[0].position[2],.75)
  restore()
  const undone=run(input(1,.4))
  assert.deepEqual(undone,expected)
  undone.marks[0].position.fill(7)
  assert.deepEqual(checkpoint(),good)
  assert.throws(()=>createTransfer({...cfg,tolerance:.1}).restore(saved[1]))
})

test('tracking loss clears the carrier, never bridges a gap',()=>{
  const {run}=setup()
  run(input(0,-.5))
  const mark=run(input(1,.3)).marks[0]
  const lost=run({tick:2,dt:1/24,actors:[]})
  assert.equal(lost.carried.length,0)
  const recovered=run(input(3,.7))
  assert.equal(recovered.deposits.length,0)
  assert.equal(recovered.marks.length,1)
  assert.deepEqual(recovered.marks[0].position,mark.position)
})

test('arbitrary medium, scaled rotated body, independent actor and rate-invariant exposure',()=>{
  function film(hz,scale,z) {
    const b={id:'p/2',body:'orb',radius:.05*scale,offset:[.1*scale,0,0]}
    const transfer=createTransfer({probes:[b,p],media:[{...wet,id:'ochre',sources:['paint']}],
      receivers:[{id:'paint',bounds:[-2*scale,-1+z,0,1+z]},
        {id:'floor',bounds:[0,-1+z,2*scale,1+z]}]})
    const step=(tick,x)=>transfer.step({tick,dt:1/hz,
      bodies:[{id:'orb',position:[x*scale,b.radius,z],rotation:[0,1,0,0]}]}, {contacts:[],surfaces:[]})
    let out
    for(let i=0;i<hz;i++) out=step(i,-.4)
    const amount=out.carried[0].amount
    assert.equal(out.carried.length,1)
    const mark=step(hz,.5).deposits[0]
    near(mark.position[0],.4*scale)
    near(mark.position[2],z)
    near(mark.radius,b.radius)
    assert.equal(mark.medium,'ochre')
    return amount
  }
  near(film(24,1,-3),film(60,2,8))
})

test('soil destination uses sampled contact, clips raised toes and bounds old marks',()=>{
  const {run}=setup({probes:[p],media:[{...wet,targets:['earth']}],maxMarks:1})
  run(input(0,-.4))
  const frame=input(1,-1.55)
  frame.actors[0].joints.tip[1]=.2
  const copy=structuredClone(frame)
  const out=run(frame)
  assert.deepEqual(copy,frame)
  assert.ok(out.marks[0].end[0]<-1.52)
  const slid=run(input(2,-1.8))
  assert.equal(slid.marks.length,1)
  assert.equal(slid.marks[0].tick,2)
  let empty
  for(let tick=3;tick<18;tick++) empty=run({tick,dt:2})
  assert.equal(empty.marks.length,0)
})

test('integration captures same-frame wet crossing and settles on the dry receiver',()=>{
  const system=createSystem({surfaces,probes:[p],transfer:{receivers:[receiver],media:[wet]}})
  system.step(input(0,-1.2))
  const before=system.snapshot()
  const out=system.step(input(1,.25))
  assert.deepEqual(out.events.filter(e=>e.kind==='water').map(e=>e.phase),['enter','exit'])
  assert.equal(out.channels.environment.contacts.length,0)
  const film=out.channels.environment.transfer
  assert.equal(film.deposits.length,1)
  assert.ok(film.deposits[0].amount>0 && film.deposits[0].amount<.1)
  system.restore(JSON.parse(JSON.stringify(before)))
  assert.deepEqual(system.step(input(1,.25)),out)
})

if(process.env.TRANSFER_TAKES) test('24 fps authored take: bypass only misses water, undo matches original',async()=>{
  const {join}=await import('node:path')
  const {readFileSync,createReadStream,writeFileSync}=await import('node:fs')
  const {createInterface}=await import('node:readline')
  const {createHash}=await import('node:crypto')
  const results={}
  for(const name of ['original','bypass','undo']) {
    const base=join(process.env.TRANSFER_TAKES,name)
    const take=JSON.parse(readFileSync(base+'.json','utf8'))
    const transfer=createTransfer({probes:take.system.probes,
      media:[{id:'wet',sources:['ford'],targets:['loam','deck'],halfLife:5},
             {id:'mud',sources:['loam'],targets:['deck'],wash:['ford'],halfLife:14}],
      receivers:[{id:'deck',bounds:[2.44,-2,4,2],y:0}]})
    const sha=createHash('sha256'), marks=[]
    let frames=0
    for await(const line of createInterface({input:createReadStream(base+'.ndjson'),crlfDelay:Infinity})) {
      const {frame,surfaces,contacts,edges}=JSON.parse(line)
      const result=transfer.step(frame,{surfaces,contacts,events:edges})
      sha.update(JSON.stringify(result))
      marks.push(...result.deposits)
      frames++
    }
    assert.equal(frames,take.frames)
    results[name]={frames,digest:sha.digest('hex'),marks}
  }
  writeFileSync(join(process.env.MAP_DIST,'takes.json'),JSON.stringify(results,null,2))
  assert.deepEqual(results.original,results.undo)
  assert.ok(results.original.marks.some(m=>m.medium==='wet'))
  assert.ok(!results.bypass.marks.some(m=>m.medium==='wet'))
  for(const take of Object.values(results)) assert.ok(take.marks.some(m=>m.medium==='mud'))
})
