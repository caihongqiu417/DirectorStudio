import assert from 'node:assert/strict'
import {test} from 'node:test'
import {blank,compile,deg,horizontal,overlaps,Session,walk,walker,type Compiled,type XYZ} from '../../sdk/index.js'
import {scenes,weather} from './scenes.js'

/** A camera may pass through a wall even if its endpoints are valid.
 * Use the same swept, floor-following traversal as the player. */
function reaches(site:Compiled,from:XYZ,to:XYZ){
  const floor=site.ground.floor(horizontal(from))
  const [x,,z]=walk(site,[from[0],floor,from[2]],to[0]-from[0],to[2]-from[2])
  assert.ok(Math.hypot(x-to[0],z-to[2])<.001,'步行未到达机位')
}

for(const scene of scenes)test(scene.title+' · 空工程提案、重开、三种天气与机位通行',()=>{
  const session=new Session(blank())
  const first=session.propose(scene.ops,scene.title)
  assert.ok(first.diff.added.length>0)
  assert.equal(session.world.nodes.length,0)
  session.discard(first.id)
  assert.equal(session.world.nodes.length,0)
  const preview=session.propose(scene.ops,scene.title)
  session.approve(preview.id)
  const saved=JSON.stringify(session.world)
  const reopened=new Session(JSON.parse(saved))
  const site=compile(reopened.world)
  assert.deepEqual(reopened.world.cameras.map(c=>c.view),[scene.view,scene.end,...Object.values(scene.extra)])
  assert.deepEqual(site.notes,[])
  for(const {view,name} of reopened.world.cameras){
    const p=horizontal(view.eye),y=view.eye[1]
    assert.ok(y>site.ground.floor(p),name+' 低于地板')
    assert.equal(site.obstacles.some(o=>o.low<y&&o.high>y&&overlaps(o,p,walker.radius)),false,name+' 位于障碍内')
  }
  reaches(site,scene.view.eye,scene.end.eye)
  if(scene.extra.inside)reaches(site,scene.end.eye,scene.extra.inside.eye)
  for(const [name,values] of Object.entries(weather)){
    const change=reopened.propose([{op:'sky',values}],name)
    assert.deepEqual(change.diff,{added:[],modified:[],removed:[],fields:['sky']})
    reopened.approve(change.id)
    assert.deepEqual(compile(reopened.world).objects,site.objects)
    assert.deepEqual(reopened.world.cameras,session.world.cameras)
  }
})

test('背光机位对准日落主光，视线经过拱洞',()=>{
  const scene=scenes.find(s=>s.extra.backlit)!
  const {eye,target}=scene.extra.backlit
  const [x,y,z]=target.map((v,i)=>v-eye[i])
  const sun=weather.sunset
  const height=Math.sin(Math.PI*(sun.hour!-6)/12)*63
  assert.ok(Math.abs(Math.atan2(x,z)/deg-sun.azimuth!)<.25)
  assert.ok(Math.abs(Math.atan2(y,Math.hypot(x,z))/deg-height)<.25)
  const session=new Session(blank())
  const preview=session.propose(scene.ops)
  const gate=compile(preview.world).byId.get('gate')!
  assert.ok(gate.body.kind==='shape'&&gate.body.shape==='arch')
  // The clear opening is rectangular until the spring line of the arch.
  const k=(gate.position[2]-eye[2])/z
  assert.ok(k>0&&Math.abs(eye[0]+x*k-gate.position[0])<gate.body.width*.34)
  assert.ok(eye[1]+y*k<gate.position[1]+gate.body.height-gate.body.width/2)
  session.discard(preview.id)
})
