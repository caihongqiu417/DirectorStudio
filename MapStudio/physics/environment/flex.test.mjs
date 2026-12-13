import test from 'node:test'
import assert from 'node:assert/strict'
import {createFlex} from './flex.mjs'

const base={id:'a',anchor:[0,0,0],tip:[0,1,0],radius:.045,frequency:1.8,damping:.32}
const make=(changes={})=>createFlex({elements:[{...base,...changes}]})
const probe=(position,id='p')=>({id,radius:.075,position})
const run=(s,tick,...probes)=>s.step({tick,dt:1/24},{probes})
const dist=(a,b)=>Math.hypot(...a.map((v,k)=>v-b[k]))
function near(a,b,tolerance=1e-10) {assert.ok(Math.abs(a-b)<=tolerance,a+' vs '+b)}

test('approach, hold, underdamped release and return at 24 fps',()=>{
  const s=make(), result=[]
  for(let i=0;i<120;i++) {
    const x=i<10?-.3+.025*i:i<35?-.05:Math.max(-.45,-.05-(i-35)*.04)
    const {elements:[e]}=run(s,i,{...probe([x,.7,0]),actor:'performer',joint:'hand'})
    result.push(e)
    near(Math.hypot(...e.rotation),1)
    assert.deepEqual(e.points[0],base.anchor)
    for(let k=1;k<e.points.length;k++) near(dist(e.points[k],e.points[k-1]),.25)
    assert.ok(e.residual<1e-6)
  }
  assert.equal(result[0].offset,0)
  assert.ok(result[15].tip[0]>.11)
  for(const e of result.slice(20,35)) {
    assert.deepEqual(e.contacts,['p'])
    near(e.offset,result[20].offset,1e-5)
  }
  assert.ok(result[42].tip[0]<-.03)
  assert.ok(result[119].offset<1e-6)
  assert.equal(run(s,120,probe([-.04,.7,0])).events[0].type,'flex.enter')
})

test('single frame pass reports both edges, leaves motion without residual contact',()=>{
  const s=make()
  run(s,0,probe([-.8,.98,0]))
  const {events,elements:[e]}=run(s,1,probe([.8,.98,0]))
  assert.deepEqual(events.map(x=>x.type),['flex.enter','flex.exit'])
  assert.ok(events[0].alpha<events[1].alpha)
  assert.ok(e.offset>.05 && e.contacts.length===0 && !e.undersampled)
})

test('hanging segment, prop reblocking, broadphase and undo restore world geometry',()=>{
  const s=make({id:'weight',anchor:[0,.63,0],tip:[0,.1,0],radius:.04,
    frequency:1.2,curvature:0,probes:['object']})
  function take(z) {
    const path=[]
    for(let i=0;i<30;i++) {
      const b={...probe([-.4+.04*i,.067,z],'object'),radius:.067,body:'B'}
      path.push(run(s,i,b,probe([0,.3,0],'ignore')))
    }
    return path
  }
  const start=s.snapshot()
  const original=take(0)
  s.restore(JSON.parse(JSON.stringify(start)))
  const bypass=take(.12)
  s.restore(start)
  assert.deepEqual(take(0),original)
  assert.ok(original.some(o=>o.elements[0].offset>.2))
  assert.ok(bypass.every(o=>o.elements[0].offset===0 && o.events.length===0))
  for(const {elements:[e]} of original) near(dist(e.anchor,e.tip),.53)
})

test('dropout exits once and cannot create a sweep on return, contact checkpoint is isolated',()=>{
  const s=make()
  const input=probe([-.08,.7,0]), copy=structuredClone(input)
  const initial=run(s,0,input)
  const checkpoint=JSON.parse(JSON.stringify(s.snapshot()))
  initial.elements[0].points[0].fill(24)
  initial.elements[0].contacts.length=0
  assert.deepEqual(input,copy)
  const out=run(s,1)
  assert.equal(out.events[0].type,'flex.exit')
  assert.equal(out.events[0].alpha,0)
  assert.equal(run(s,2,probe([.8,.7,0])).events.length,0)
  s.restore(checkpoint)
  assert.deepEqual(run(s,1),out)
  assert.throws(()=>make({frequency:1}).restore(checkpoint))
})

test('mirror, scale and translation give the same normalized angular response',()=>{
  const a=make(),b=make({id:'other',anchor:[2,3,4],tip:[2,5,4],radius:.09})
  for(let i=0;i<40;i++) {
    const x=-.5+i*.03
    const f=run(a,i,probe([x,.7,.06])).elements[0]
    const g=run(b,i,{...probe([2-2*x,4.4,4.12]),radius:.15}).elements[0]
    near(g.angle,f.angle,1e-9)
    near(g.offset,2*f.offset,1e-9)
    near(g.tip[0],2-2*f.tip[0],1e-9)
    near(g.tip[2],4+2*f.tip[2],1e-9)
  }
})

test('limited angle and anchored overlap are reported, order of probes is stable',()=>{
  const s=make({maxAngle:.15}), t=make({maxAngle:.15})
  for(let i=0;i<20;i++) {
    const inputs=[probe([0,0,0],'root'),probe([0,.4,.015],'side')]
    const a=run(s,i,...inputs)
    assert.deepEqual(a,run(t,i,...inputs.reverse()))
    assert.ok(a.elements[0].angle<=.15+1e-10)
    near(a.elements[0].residual,.12)
  }
  assert.ok(run(s,20,probe([500,0,0],'root')).elements[0].undersampled)
})

test('bad configuration, duplicate tracking and clock reversal fail without advancing',()=>{
  assert.throws(()=>make({tip:[0,0,0]}))
  assert.throws(()=>make({damping:2}))
  assert.throws(()=>make({frequency:NaN}))
  const s=make()
  run(s,0)
  const before=s.snapshot()
  assert.throws(()=>run(s,0))
  assert.throws(()=>run(s,1,probe([0,0,0]),probe([0,0,0])))
  assert.deepEqual(s.snapshot(),before)
})

test('recorded actor reblocking and free prop with core checkpoints',{skip:!process.env.FLEX_TAKES},async()=>{
  const {createTimeline}=await import('../core/index.mjs')
  const {createSystem}=await import('./index.mjs')
  const {readFileSync,createReadStream,writeFileSync}=await import('node:fs')
  const {createInterface}=await import('node:readline')
  const {join}=await import('node:path')
  const flex={elements:[
    {id:'hanging',anchor:[-1.75,.63,.035],tip:[-1.75,.1,.035],radius:.04,frequency:1.2,damping:.32,curvature:.15},
    {id:'lateral',anchor:[-.08,.52,-1],tip:[-.08,.52,-.5],radius:.024,frequency:2.5}
  ]}
  const records={}
  for(const name of ['original','bypass','undo']) {
    const path=join(process.env.FLEX_TAKES,name)
    const {system:{probes},fps,frames}=JSON.parse(readFileSync(path+'.json','utf8'))
    const input=[]
    for await(const line of createInterface({input:createReadStream(path+'.ndjson'),crlfDelay:Infinity}))
      input.push(JSON.parse(line).frame)
    assert.equal(input.length,frames)
    const timeline=createTimeline({fps,length:frames,sample:i=>input[i],
      systems:{environment:createSystem({probes,flex})}})
    try {
      const at=i=>timeline.at(i).channels.environment.flex
      const trace=records[name]=input.map((_,i)=>at(i))
      for(const i of [20,46,85,226,262,12]) assert.deepEqual(at(i),trace[i])
    } finally {timeline.dispose()}
  }
  writeFileSync(join(process.env.MAP_DIST,'flex-takes.json'),JSON.stringify({flex,records}))
  const {original,bypass,undo}=records
  assert.deepEqual(original,undo)
  assert.ok(original.some(t=>t.elements[0].contacts.length))
  assert.ok(bypass.every(t=>t.elements[0].offset===0))
  assert.ok(original.some(t=>t.elements[1].contacts.includes('ball')))
  assert.deepEqual(original.map(t=>t.elements[1]),bypass.map(t=>t.elements[1]))
})
