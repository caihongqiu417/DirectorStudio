import test from 'node:test'
import assert from 'node:assert/strict'
import { scalePlan,planPoint,PreviewStream,type XZ } from '../sdk/index.js'

test('a ruler rescales a rotated plan around the image centre',()=>{
  for(const [width,height] of [[900,1200],[1200,400]]){
    const b={width,height,pins:[{uv:[.1,.3] as XZ,at:[1,2] as XZ},{uv:[.7,.9] as XZ,at:[4,6] as XZ}]}
    const scaled={...b,pins:scalePlan(b,20)}
    assert.throws(()=>scalePlan(b,0))
    const [p,q]=scaled.pins
    assert.equal(q.at[0]-p.at[0],12)
    assert.equal(q.at[1]-p.at[1],16)
    const old=planPoint(b,[.5,.5],10)
    planPoint(scaled,[.5,.5],10).forEach((n,i)=>assert.ok(Math.abs(n-old[i])<1e-6))
  }
})

test('a late neural preview result cannot replace a newer camera or document',async()=>{
  const released:number[]=[],displayed:number[]=[]
  const waiting:((image:number)=>void)[]=[]
  const stream=new PreviewStream<string,number>(()=>new Promise(resolve=>waiting.push(resolve)),i=>released.push(i))
  const rgba=new Uint8Array(4)
  const submit=(revision:number)=>stream.submit({width:1,height:1,keys:[],projection:[],cameraToWorld:[],
    id:rgba,depth:rgba,normal:rgba,block:'image',seconds:0,revision},x=>displayed.push(x))
  const old=submit(0),fresh=submit(1)
  waiting[1](1);waiting[0](0)
  assert.ok(await fresh);assert.ok(!await old)
  const stale=submit(2)
  stream.clear();waiting[2](2)
  assert.ok(!await stale)
  assert.deepEqual(displayed,[1]);assert.deepEqual(released,[0,2])
})
import { Session,blank,compile,walk,interpret,readWorld,matchStroke,landing,landingHeight,worldXZ,outline,type Stroke,type XYZ } from '../sdk/index.js'

test('walk height follows both stair noses after rotation and non-uniform scaling',()=>{
  for(const yaw of [0,37,-124]){
    const n=readWorld({...blank(),nodes:[{id:'gate',name:'楼',position:[3,2,5],rotation:[0,yaw,0],
      scale:[1.1,1.5,.8],body:{kind:'building',depth:6,porch:1,entry:'through'}}]}).nodes[0]
    const b=n.body
    if(b.kind!=='building')throw Error()
    const height=(x:number,z:number)=>landingHeight(n,b,worldXZ(n,[x,z]))
    for(const [z,h] of [[4.2,.35],[4.4,.215],[4.6,.215],[4.8,.102]])
      assert.ok(Math.abs(height(0,z)!-(2+1.5*h))<1e-6)
    assert.equal(height(0,5.02),undefined)
    assert.equal(height(0,-4.8),undefined)
    assert.equal(height(2.5,4.8),undefined)
  }
})

test('a facade trace edits only visible IDs even with identical XZ below',()=>{
  const s=new Session({...blank(),nodes:[0,4].map((y,i)=>({id:'slab'+i,name:'框架',body:{kind:'shape'},position:[0,y,0]}))})
  const site=compile(s.world)
  const stroke:Stroke={tool:'loop',points:[[0,1],[0,1],[0,1]],radius:0,surface:{ids:['slab1'],samples:[[0,5,1]]}}
  assert.deepEqual(matchStroke(site,stroke).map(n=>n.id),['slab1'])
  assert.throws(()=>outline(stroke))
  const selection={ids:['slab1','slab0'],stroke}
  const propose=(target:string)=>interpret(site,{summary:'刷砖',actions:[{action:'edit',target,material:'brick'}]},{selection})
  assert.throws(()=>propose('slab0'))
  assert.throws(()=>interpret(site,{summary:'全局',actions:[{action:'sky',hour:10}]},{selection}))
  const p=s.propose(propose('selection'))
  assert.deepEqual(p.diff.modified,['slab1'])
  s.discard(p.id)
  assert.equal(s.revision,0)
})

test('closed, entry and through use the same measured doorway, including rotated geometry',()=>{
  for(const yaw of [0,90]){
    const p=(x:number,z:number):XYZ=>yaw?[z,0,-x]:[x,0,z]
    for(const entry of ['closed','front','through']){
      const site=compile(readWorld({...blank(),nodes:[{id:'door',name:'建筑',body:{kind:'building',entry},rotation:[0,yaw,0]}]}))
      const advance=(x:number,d:number,r=.28)=>{
        const [dx,,dz]=p(0,d)
        return walk(site,p(x,6),dx,dz,r)
      }
      const axis=yaw?0:2
      const middle=advance(0,-6)
      if(entry==='closed')assert.ok(middle[axis]>3)
      else {
        assert.ok(Math.abs(middle[axis])<1e-5)
        assert.equal(middle[1],landing)
      }
      const end=advance(0,-12)
      if(entry==='through')assert.ok(Math.abs(end[axis]+6)<1e-5)
      else assert.ok(end[axis]>-3)
      assert.ok(advance(2,-7)[axis]>3)
      assert.ok(advance(0,-7,1.2)[axis]>3)
    }
  }
})

test('old files retain terrain while new slopes are measured at three scales',()=>{
  for(const span of [60,120,400]){
    const land=(profile?:string)=>compile(readWorld({...blank('复测',33),terrain:{profile,form:'valley',span,relief:span/4}})).ground
    const old=land(),legacy=land('legacy'),next=land('weathered')
    const peaks:number[][]=[[],[]]
    for(let x=-48;x<=48;x+=2)for(let z=-48;z<=48;z+=2){
      const point:[number,number]=[span*x/100,span*z/100]
      assert.equal(old.height(point),legacy.height(point))
      if(Math.abs(x)<24)continue
      peaks[0].push(old.slope(point));peaks[1].push(next.slope(point))
    }
    const [before,after]=peaks.map(a=>a.sort((x,y)=>x-y)[Math.floor(a.length*.95)])
    console.log({span,before,after})
    assert.ok(after<before)
  }
})
