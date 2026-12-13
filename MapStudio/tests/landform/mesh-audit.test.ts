import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {blank, buildNavigation, compile, replayWalk, Session, type XYZ} from '../../sdk/index.js'
import {auditMesh} from './mesh.js'

// The 22 m bridge has a central pair of piers. A 2.75 m lateral shift puts
// the lower path halfway between two pairs. Keep the bridge fixed throughout.
function crossing(x:number,path:string,lift=2){
  const session=new Session(blank())
  const draft=session.propose([
    {op:'terrain',values:{span:28}},
    {op:'insert',node:{id:'upper',name:'上层桥',body:{kind:'path',use:'bridge',width:3.2,
      height:lift,points:[[-11,0],[11,0]]}}},
    {op:'insert',node:{id:'lower',name:'桥下路',body:{kind:'path',width:2,border:false,
      points:[[x,-9],[x,9]]}}},
  ])
  const site=compile(draft.world)
  session.discard(draft.id)
  const graph=buildNavigation(site,{worldId:site.world.id,markers:[{id:'a',path,t:0},{id:'b',path,t:1}]},
    {resolution:.125})
  const journey=graph.route('a','b')
  assert.ok(journey)
  const walk=replayWalk(site,journey)
  assert.ok(walk.maxError!==undefined&&walk.maxError<1e-6)
  return {site,points:journey.points,headroom:journey.minHeadroom}
}

test('mesh audit distinguishes the upper bridge and the lane below its edge beams',async()=>{
  for(const path of ['lower','upper']){
    const {site,points,headroom}=crossing(-2.75,path)
    const a=await auditMesh(site,points,path)
    assert.ok(a.triangles.paths>0&&a.triangles.terrain>0)
    assert.equal(a.missingDeck.length+a.blocked.length+a.floating.length+a.sunken.length,0)
    if(path==='upper'){
      assert.equal(a.minHeadroomM,null)
      assert.ok(a.maxSinkM>.02&&a.maxSinkM<.022) // visible transverse slats
    }else{
      assert.ok(a.minHeadroomM!==null&&headroom!==null&&a.minHeadroomM>1.75&&a.minHeadroomM<headroom-.25)
      assert.ok(a.maxAbsM<1e-6)
    }
  }
})

test('mesh audit localizes off-axis pier collisions missed by path-only navigation',async()=>{
  const {site,points}=crossing(.41,'lower')
  const a=await auditMesh(site,points,'lower')
  assert.ok(a.blocked.length>0)
  assert.ok(a.blocked.every(hit=>hit.blocker==='upper'&&Math.abs(Math.abs(hit.at[2])-1.495)<.6))
})

test('a narrow walker wholly inside a pier is still blocked',async()=>{
  const {site}=crossing(0,'lower',18)
  const a=await auditMesh(site,[[0,.055,1.495]],'lower',{radius:.2})
  assert.equal(a.blocked[0]?.blocker,'upper')
})

test('signed height diagnostics keep the original sample position and index',async()=>{
  const {site}=crossing(-2.75,'lower')
  const samples:XYZ[]=[[-2.75,.095,-4],[-2.75,.015,-3]]
  const a=await auditMesh(site,samples,'lower')
  assert.deepEqual(a.floating.map(s=>s.index),[0])
  assert.deepEqual(a.sunken.map(s=>s.index),[1])
  assert.ok(Math.abs(a.maxSinkM-.04)<1e-6&&Math.abs(a.maxFloatM-.04)<1e-6)
})
