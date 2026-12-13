import {test} from 'node:test'
import assert from 'node:assert/strict'
import {blank,nodeSchema,type Node,type XYZ} from '../sdk/model.js'
import {compile,walk} from '../sdk/compiler.js'
import {dist,horizontal,v3,worldXZ} from '../sdk/geometry.js'
import {entrySlabs} from '../sdk/structure.js'
import {readWorld,Session} from '../sdk/session.js'

function near(a:number,b:number){assert.ok(Math.abs(a-b)<1e-7,a+' ≠ '+b)}
function hall(frame:'beam'|'portal',yaw=37,scale:XYZ=[1.32,.85,1.7]){
  return nodeSchema.parse({id:'hall',name:'厅',position:[-6.2,0,4.8],rotation:[0,yaw,0],scale,
    body:{kind:'building',frame,width:7,depth:6,floorHeight:4.8,porch:1.5,entry:'through'}})
}
function terrain(form:'hills'|'ridge'|'shore'='hills'){
  return {form,span:96,relief:15,bearing:62,profile:'weathered' as const}
}
function scene(nodes:Node[],form:'hills'|'ridge'|'shore'='hills',graded?:boolean){
  const t=terrain(form)
  return readWorld({...blank('坡面',328,'slope'),nodes,terrain:graded===undefined?t:{...t,gradeEntries:graded}})
}

test('new maps grade entries, whereas a missing field keeps the old heights through loading and resaving',()=>{
  assert.equal(blank().terrain.gradeEntries,true)
  const n=hall('portal')
  const saved=scene([n])
  const again=readWorld(JSON.parse(JSON.stringify(saved)))
  assert.ok(!('gradeEntries' in again.terrain))
  const legacy=compile(again)
  const disabled=compile(scene([n],'hills',false))
  const enabled=compile(scene([n],'hills',true))
  let maxDelta=0
  for(let x=-5;x<=5;x+=.5)for(let z=-6;z<=6;z+=.25){
    const p=worldXZ(n,[x,z])
    const y=legacy.ground.height(p)
    near(y,disabled.ground.height(p))
    maxDelta=Math.max(maxDelta,Math.abs(y-enabled.ground.height(p)))
  }
  assert.ok(maxDelta>.05)
})

test('graded terrain reaches the platform and both ends of each rotated, scaled tread on slopes',()=>{
  for(const frame of ['beam','portal'] as const)for(const form of ['hills','shore','ridge'] as const){
    for(const yaw of [37,-121,180])for(const scale of [[1.32,.85,1.7],[.74,1.19,.63]] as XYZ[]){
      const n=hall(frame,yaw,scale)
      if(n.body.kind!=='building')throw Error()
      const site=compile(scene([n],form,true))
      const base=site.byId.get(n.id)!.position[1],slabs=entrySlabs(n.body)
      assert.equal(slabs.length,frame==='portal'?5:3)
      for(const s of slabs){
        for(const x of [-s.width/2,0,s.width/2]){
          for(const z of [s.z,s.z-s.depth/2,s.z+s.depth/2]){
            const p=worldXZ(n,[x,z])
            const y=site.ground.height(p)
            near(y,base)
            assert.ok(y<base+s.top*scale[1])
            if(s.z)assert.ok(y>=base+(s.top-s.height)*scale[1])
          }
          // Each tread owns its centre line and the outside edge. Higher
          // overlapping treads can own its inside edge.
          for(const z of [s.z,s.z+Math.sign(s.z)*s.depth/2]){
            near(site.ground.floor(worldXZ(n,[x,z])),base+s.top*scale[1])
          }
        }
      }
      const far=worldXZ(n,[0,12])
      near(site.ground.height(far),site.ground.sample(far).y)
    }
  }
})

test('both an ordinary building and a double portal can be walked from either side on a hillside',()=>{
  for(const frame of ['beam','portal'] as const)for(const yaw of [51,-139]){
    const n=hall(frame,yaw)
    if(n.body.kind!=='building')throw Error()
    const site=compile(scene([n],'ridge',true))
    const steps=entrySlabs(n.body)
    const front=Math.max(...steps.map(s=>s.z+s.depth/2))+.3/n.scale[2]
    const back=Math.min(...steps.map(s=>s.z-s.depth/2))-.3/n.scale[2]
    for(const [from,to] of [[front,back],[back,front]]){
      const a=worldXZ(n,[0,from]),b=worldXZ(n,[0,to])
      let feet=v3(a,site.ground.floor(a))
      const ticks=Math.ceil(dist(a,b)/.05)
      for(let k=0;k<ticks;k++)feet=walk(site,feet,(b[0]-a[0])/ticks,(b[1]-a[1])/ticks)
      near(dist(horizontal(feet),b),0)
      near(feet[1],site.ground.height(b))
    }
  }
})

test('a ground-only preview preserves old prop offsets until approval, and undo restores the old support',()=>{
  const n=hall('portal')
  if(n.body.kind!=='building')throw Error()
  const old=scene([n],'shore')
  const platform=entrySlabs(n.body)[0]
  const p=worldXZ(n,[platform.width/2-.03,platform.depth/2-.03])
  const {ground}=compile(old)
  const y=ground.floor(p)
  const lift=y-ground.height(p)
  assert.ok(lift>.01)
  const object=nodeSchema.parse({id:'prop',name:'平台物件',body:{kind:'prop',asset:'crate'},position:v3(p,lift)})
  const fixed:Node={...object,id:'fixed',position:v3(p,y+3),snap:'absolute'}
  const s=new Session({...old,nodes:[n,object,fixed]})
  const original=s.world
  const height=(site:ReturnType<typeof compile>,id='prop')=>site.byId.get(id)!.position[1]
  near(height(compile(original)),y)
  const stage=()=>s.propose([{op:'terrain',values:{gradeEntries:true}}])
  const trial=stage()
  assert.deepEqual(trial.diff,{added:[],removed:[],modified:[],fields:['terrain']})
  assert.deepEqual(trial.world.nodes,original.nodes)
  assert.equal(s.world,original)
  const candidate=compile(trial.world)
  near(height(candidate),candidate.ground.height(p)+lift)
  assert.ok(Math.abs(height(candidate)-y)>.01)
  near(height(candidate,'fixed'),y+3)
  s.discard(trial.id)
  near(height(compile(s.world)),y)
  const confirmed=s.approve(stage().id)
  const saved=readWorld(JSON.parse(JSON.stringify(confirmed)))
  assert.equal(saved.terrain.gradeEntries,true)
  near(height(compile(saved)),height(candidate))
  const undo=s.undo()
  assert.equal(s.world,confirmed)
  assert.equal(s.approve(undo.id),original)
  near(height(compile(s.world)),y)
  assert.ok(!('gradeEntries' in s.world.terrain))
})

test('overlapping shoulders respect both rotated noses and interpolate independently of document order',()=>{
  for(const yaw of [51,102,-97]){
    const a=hall('portal',yaw)
    if(a.body.kind!=='building')throw Error()
    const lower=entrySlabs(a.body)[2]
    const edge=lower.z+lower.depth/2
    // One metre separates the outer treads. The footholds are disjoint
    // but the two transition zones extend into one another.
    const b={...a,id:'adjacent',position:v3(worldXZ(a,[0,edge*2+1/a.scale[2]]))}
    const forward=compile(scene([a,b],'hills',true))
    const reverse=compile(scene([b,a],'hills',true))
    for(const site of [forward,reverse]){
      for(const [n,sign] of [[a,1],[b,-1]] as const){
        const base=site.byId.get(n.id)!.position[1]
        for(const x of [-lower.width/2,0,lower.width/2])for(const z of [lower.z,edge-.001,edge]){
          const p=worldXZ(n,[x,sign*z])
          near(site.ground.height(p),base)
          near(site.ground.floor(p),base+lower.top*n.scale[1])
        }
      }
    }
    const base=forward.byId.get(a.id)!.position[1],other=forward.byId.get(b.id)!.position[1]
    assert.ok(Math.abs(other-base)>.1)
    let previous=0
    for(let i=0;i<=100;i++){
      const p=worldXZ(a,[0,edge+i/100/a.scale[2]])
      const y=forward.ground.height(p)
      near(y,reverse.ground.height(p))
      const fraction=(y-base)/(other-base)
      // No step at the front edge and no jump to the later building.
      assert.ok(fraction>=previous-1e-8&&fraction-previous<.03)
      if(i===50)near(fraction,.5)
      previous=fraction
    }
    near(previous,1)
  }
})
