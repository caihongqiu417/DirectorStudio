import test from 'node:test'
import assert from 'node:assert/strict'
import {blank,buildNavigation,compile,replayWalk,Session,type XZ,type XYZ} from '../sdk/index.js'

test('坡地直连，分别从两端按脚底高往返复走',()=>{
  const session=new Session(blank('坡地',347,'site'))
  const preview=session.propose([{op:'terrain',values:{form:'hills',relief:3}}],'起伏地形')
  assert.equal(session.world.terrain.relief,0)
  const site=compile(session.approve(preview.id))
  const a:XZ=[1,2],rules={mode:'links'} as const
  const feet=(p:XZ):XYZ=>[p[0],site.ground.height(p),p[1]]
  for(const b of [[4,2],[17,2]] as XZ[]){
    const graph=buildNavigation(site,{worldId:'site',markers:[{id:'a',at:a},{id:'b',at:b}],
      links:[{id:'direct',from:'a',to:'b',twoWay:true}]},rules)
    assert.deepEqual(graph.rejections,[])
    const A=feet(a),B=feet(b)
    function measure(from:string,to:string,start:XYZ,end:XYZ){
      const trip=graph.route(from,to)
      assert.ok(trip)
      assert.equal(trip.segments.length,1)
      assert.equal(trip.segments[0].source,'direct')
      assert.deepEqual(trip.points[0],start)
      assert.deepEqual(trip.points.at(-1),end)
      const floorErrorM=Math.max(...trip.points.map(([x,y,z])=>Math.abs(site.ground.height([x,z])-y)))
      const {maxError,endError}=replayWalk(site,trip,rules)
      assert.ok(maxError!==undefined&&maxError<1e-6)
      assert.ok(endError!==undefined&&endError<1e-6)
      assert.ok(floorErrorM<1e-6)
      return {samples:trip.points.length,lengthM:trip.length,floorErrorM,maxErrorM:maxError,endErrorM:endError}
    }
    const forward=measure('a','b',A,B),reverse=measure('b','a',B,A)
    const horizontalM=b[0]-a[0]
    assert.ok(forward.lengthM>horizontalM)
    assert.ok(Math.abs(forward.lengthM-reverse.lengthM)<1e-6)
    console.log(JSON.stringify({feetA:A,feetB:B,startHeightM:A[1]+1,horizontalM,
      extraLengthM:forward.lengthM-horizontalM,forward,reverse}))
  }
})
