import assert from 'node:assert/strict'
import {test} from 'node:test'
import * as T from 'three'
import {MeshBVH} from 'three-mesh-bvh'
import {type RestSurface,type XYZ,restSurfaceSchema} from '../sdk/model.js'
import {measureTops,topMeasurementBudget} from '../sdk/surface-measure.js'
import {library} from '../sdk/library.js'
import {scanTops} from '../sdk/top-measurements.js'
import {scanTriangles} from '../tools/measure-tops.mjs'

type Face=readonly [XYZ,XYZ,XYZ]
function top(l:number,r:number,b:number,f:number,y=1):Face[]{
  const a:XYZ=[l,y,b],c:XYZ=[r,y,f]
  return [[a,[l,y,f],c],[a,c,[r,y,b]]]
}
const covers=({center:[u,,v],width,depth}:RestSurface,x:number,z:number)=>
  Math.abs(x-u)<width/2&&Math.abs(z-v)<depth/2

test('unit-height planes preserve origin, elevation, axis convention and full extents',()=>{
  const surface=top(-1,1,-.5,.5)
  const measured=measureTops(surface.values())
  assert.equal(measured.length,1)
  const [{center,width,depth}]=measured
  assert.deepEqual(center,[0,1,0])
  assert.ok(width>1.99&&width<2&&depth>.99&&depth<1)
  assert.deepEqual(measureTops([...surface].reverse()),measured)
  assert.deepEqual(measureTops(surface.map(([a,b,c])=>[a,c,b] as Face)),[])
  assert.deepEqual(measureTops([]),[])
  assert.deepEqual(measureTops(top(-1,1,-1,1,-.3)),[])
  assert.deepEqual(measureTops(top(-.017,.017,-.2,.2)),[])
  assert.deepEqual(measureTops([[[0,.5,0],[0,.5,1],[1,.81,1]]]),[])
  assert.throws(()=>measureTops([[[NaN,1,1],[0,0,0],[0,0,1]]]),/有限/)
})

test('a hole much narrower than one cell survives even with duplicated triangles',()=>{
  // The hole is wholly inside a cell. A centre-only or corners-only ray test
  // would miss it, and area summation would be fooled by the duplicated slab.
  const q=.034,r=.035
  const ring=[...top(-1,q,-1,1),...top(r,1,-1,1),...top(q,r,-1,q),...top(q,r,r,1)]
  const result=measureTops([...ring,...ring])
  assert.ok(result.length>=2)
  assert.ok(result.every(s=>!covers(s,(q+r)/2,(q+r)/2)))
  assert.ok(result.reduce((sum,s)=>sum+s.width*s.depth,0)>3.7)
})

test('narrow raised handle, hanging underside and vertical sheet all block placement',()=>{
  const slab=top(-1,1,-.5,.5,.61)
  const handle=top(.041,.042,-.5,.5,.82)
  const underside=top(.35,.62,-.5,.5).map(([a,b,c])=>[a,c,b] as Face)
  const wall:Face[]=[[[-.25,.61,-.5],[-.25,.61,.5],[-.25,.9,.5]]]
  const surfaces=measureTops([...slab,...handle,...underside,...wall])
  assert.ok(surfaces.length>=3)
  for(const s of surfaces){
    assert.equal(s.center[1],.61)
    for(const x of [-.25,.0415,.5])assert.ok(!covers(s,x,0))
  }
  for(const x of [-.75,-.12,.19,.79])assert.ok(surfaces.some(s=>covers(s,x,0)))
})

test('upper and lower shelves yield separately reachable pieces, not a box top',()=>{
  const upper=top(-1,.25,-1,1,1),lower=top(-1,1,-1,1,.425)
  const surfaces=measureTops([...lower,...upper])
  assert.equal(surfaces.length,2)
  assert.ok(surfaces.some(s=>s.center[1]===1&&covers(s,-.9,0)))
  assert.ok(surfaces.some(s=>s.center[1]===.425&&covers(s,.8,0)))
  assert.ok(!surfaces.some(s=>s.center[1]===.425&&covers(s,0,0)))
})

test('streaming upload may reuse one mutable set of triangle vertices',()=>{
  const flat=top(-.5,.5,-.5,.5)
  function* triangles(){
    const reusable:Face=[[0,0,0],[0,0,0],[0,0,0]]
    for(const tri of flat){
      tri.forEach((v,i)=>Object.assign(reusable[i],v))
      yield reusable
    }
  }
  assert.deepEqual(measureTops(triangles()),measureTops(flat))
})

test('over-budget models never expose a partial support surface',t=>{
  const slab=top(-.5,.5,-.5,.5)
  const [a,b,c]=slab[0],underside:Face=[a,c,b]
  let consumed=0,closed=false
  function* tooMany(){
    try{for(;;){consumed++;yield slab[consumed%2]}}
    finally{closed=true}
  }
  const stripes=Array.from({length:128},(_,i)=>top((i+.15)/128,(i+.85)/128,0,1)).flat()
  const base:Face=[[0,0,0],[0,0,1],[1,0,1]]
  function rejected(faces:Iterable<Face>,expected:string){
    const reasons:string[]=[],start=performance.now()
    assert.deepEqual(measureTops(faces,reason=>reasons.push(reason)),[])
    assert.deepEqual(reasons,[expected])
    t.diagnostic(expected+' '+(performance.now()-start).toFixed(1)+'ms')
  }
  rejected(tooMany(),'triangles')
  assert.equal(consumed,topMeasurementBudget.triangles+1)
  assert.ok(closed)
  rejected([...slab,...Array<Face>(200).fill(underside)],'clipping')
  rejected([...slab,...Array<Face>(16).fill(slab[0])],'fragments')
  rejected([base,...stripes,...stripes],'coverage')
})

function checkHits(faces:Face[],surfaces:RestSurface[]){
  // Independent first hit on original triangle positions, with both
  // windings as occluders. Include the exact edges and four corners.
  const g=new T.BufferGeometry()
  const vertices=new Float32Array(faces.length*9)
  let k=0
  for(const tri of faces)for(const p of tri)for(const v of p)vertices[k++]=v
  g.setAttribute('position',new T.BufferAttribute(vertices,3))
  const tree=new MeshBVH(g)
  const ray=new T.Ray(new T.Vector3(),new T.Vector3(0,-1,0))
  let hits=0,peakGap=0,peakRise=0,minNormal=1
  for(const s of surfaces){
    const [x,y,z]=s.center
    for(let i=0;i<=14;i++)for(let j=0;j<=14;j++){
      ray.origin.set(x+s.width*(i/14-.5),2,z+s.depth*(j/14-.5))
      const hit=tree.raycastFirst(ray,T.DoubleSide)
      assert.ok(hit?.face,'uncovered '+ray.origin.toArray())
      hits++
      peakGap=Math.max(peakGap,y-hit.point.y)
      peakRise=Math.max(peakRise,hit.point.y-y)
      minNormal=Math.min(minNormal,hit.face.normal.y)
    }
  }
  g.dispose()
  return {hits,peakGap,peakRise,minNormal}
}

test('every complete static variant agrees with the catalogue and original GLB triangle hits',async t=>{
  const scans=library.filter(x=>x.source==='scan')
  assert.deepEqual(Object.keys(scanTops),scans.map(n=>n.id))
  let variants=0,triangles=0,usable=0,areas=0,hits=0,peakGap=0,peakRise=0,minNormal=1
  let maxGapMetres=0,totalMs=0,slowest={id:'',ms:0}
  const examples=[]
  for(const item of scans){
    const profiles=await scanTriangles(item)
    assert.equal(profiles.length,item.variants?.length??1)
    assert.equal(scanTops[item.id].length,profiles.length)
    for(let i=0;i<profiles.length;i++){
      const started=performance.now()
      const surfaces=measureTops(profiles[i],reason=>assert.fail(item.id+' '+reason))
      const ms=performance.now()-started
      totalMs+=ms
      if(ms>slowest.ms)slowest={id:item.id+'#'+i,ms}
      assert.deepEqual(surfaces,scanTops[item.id][i],item.id+'#'+i)
      variants++;triangles+=profiles[i].length
      if(!surfaces.length)continue
      const {width,depth}=item.bounds![i]
      for(const s of surfaces){
        restSurfaceSchema.parse(s)
        assert.ok(Math.abs(s.center[0])+s.width/2<=width/2+1e-8)
        assert.ok(Math.abs(s.center[2])+s.depth/2<=depth/2+1e-8)
        assert.ok(s.center[1]>0&&s.center[1]<=1+1e-8)
      }
      const ray=checkHits(profiles[i],surfaces)
      assert.ok(ray.peakGap<.003001&&ray.peakRise<1e-6,item.id+'#'+i+JSON.stringify(ray))
      assert.ok(ray.minNormal>.998,item.id+' upward-facing first hit')
      usable++;areas+=surfaces.length;hits+=ray.hits
      peakGap=Math.max(peakGap,ray.peakGap)
      maxGapMetres=Math.max(maxGapMetres,ray.peakGap*item.height)
      peakRise=Math.max(peakRise,ray.peakRise)
      minNormal=Math.min(minNormal,ray.minNormal)
      if(['desk','teatable','bench','crate','rack','condenser'].includes(item.id)){
        const {center,width,depth}=surfaces[0]
        examples.push({id:item.id,variant:i,metres:[...center,width,depth].map(v=>v*item.height),peakGapMetres:ray.peakGap*item.height})
      }
    }
  }
  assert.ok(scanTops.desk[0][0].width>2&&scanTops.teatable[0][0].depth>1)
  assert.ok(scanTops.bench[0][0].center[1]<.9&&scanTops.crate[0].length>=2)
  t.diagnostic(JSON.stringify({models:scans.length,variants,triangles,usable,areas,hits,peakGap,peakRise,maxGapMetres,minNormal,totalMs,slowest,examples}))
})
