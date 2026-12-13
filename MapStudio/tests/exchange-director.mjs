// Offline regression for the Director adapter. Run after build and exchange.mjs.
import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {unzipSync,strFromU8} from 'fflate'
import {pack,stageTerrain} from '../adapters/director/pack.mjs'
import {readExchange} from '../dist/sdk/exchange.js'

const [folder,out]=process.argv.slice(2)
const doc=readExchange(JSON.parse(await readFile(join(folder,'manifest.json'),'utf8')))
console.log(await pack(folder,out))
const files=unzipSync(await readFile(out))
const published=JSON.parse(strFromU8(files['project.director']))
const {splits,baked}=JSON.parse(strFromU8(files['Credits/ZaojingParts.txt']))
const stage=JSON.parse(strFromU8(files['Credits/ZaojingStage.txt']))
assert.equal(stage.objects.length,published.props.length)
assert.equal(stage.worldId,doc.id)
assert.equal(stage.obstacles.length,doc.obstacles.length)
assert.deepEqual(stage.markers,(doc.markers??[]).map(({id,tags,translation:[x,y,z]})=>
  ({id,tags,position:{x:-x||0,y,z}})))
for(const [i,o] of doc.obstacles.entries()){
  const row=stage.obstacles[i]
  assert.equal(row.id,o.id)
  assert.equal(row.yaw,-o.yaw||0)
  assert.equal(row.center.x,-o.center[0]||0)
  assert.equal(row.center.z,o.center[1])
  assert(Math.abs(row.center.y-row.size.y/2-o.low)<1e-6)
  assert(Math.abs(row.center.y+row.size.y/2-o.high)<1e-6)
}
if(doc.navigationSHA256)assert.equal(createHash('sha256').update(files['Credits/ZaojingNavigation.txt']).digest('hex'),doc.navigationSHA256)
function triangles(hash){
  const bytes=Buffer.from(files['Models/'+hash+'.glb'])
  const glb=JSON.parse(bytes.toString('utf8',20,20+bytes.readUInt32LE(12)))
  return glb.meshes[0].primitives.reduce((s,p)=>s+glb.accessors[p.indices].count/3,0)
}
const base=published.stage.terrain
assert.equal(published.stage.set,'Terrain')
assert.equal(base.ridge,0)
assert.equal(base.relief,0)
assert.equal(base.centerZ,0)
assert.equal(base.width,Math.min(doc.terrain.span,160))
const models=new Map(doc.meshes.map(m=>[m.hash,m]))
for(const n of doc.nodes.filter(n=>n.mesh)){
  const p=published.props.find(prop=>prop.id===n.id)
  const parts=splits.find(s=>s.id===n.id)
  if(parts){
    assert.equal(parts.original,n.mesh)
    assert.equal(p.asset,'glb:'+parts.body)
    assert.equal(triangles(parts.body)+triangles(parts.floor),models.get(n.mesh).triangles)
    const floor=published.props.find(item=>item.id===parts.floorId)
    assert.equal(floor.asset,'glb:'+parts.floor)
    assert(floor.walkSurface)
    for(const k of ['position','rotation','scale'])assert.deepEqual(floor[k],p[k])
  }else{
    const transformed=baked.find(m=>m.original===n.mesh)
    if(transformed)assert.equal(triangles(transformed.output),models.get(n.mesh).triangles)
    assert.equal(p.asset,'glb:'+(transformed?.output??n.mesh))
  }
  assert.equal(p.position.x,-n.translation[0]||0)
  assert.equal(p.position.z,n.translation[2])
  assert.equal(p.walkSurface,n.collision==='floor')
  if(n.kind==='terrain')assert(base.baseY<models.get(n.mesh).min[1]+n.translation[1])
}
assert.equal(published.props.length,doc.nodes.filter(n=>n.mesh).length+splits.length)
const checked=new Set()
for(const row of strFromU8(files['package.sha256']).trim().split('\n')){
  const path=row.slice(66)
  assert.equal(createHash('sha256').update(files[path]).digest('hex'),row.slice(0,64))
  checked.add(path)
}
assert.equal(checked.size,Object.keys(files).length-1)

// Arbitrary rotated, tilted, non-uniformly scaled flat deck. Its local
// Y bound alone is insufficient after rotation around the local X axis.
const tilted=stageTerrain({
  terrain:{span:600},meshes:[{hash:'floor',min:[0,0,-3],max:[4,0,4]}],
  nodes:[{collision:'floor',mesh:'floor',translation:[-35,-8,47],
    rotation:[Math.SQRT1_2,0,0,Math.SQRT1_2],scale:[1,1,2]}]
})
assert.equal(tilted.width,160)
assert(tilted.baseY < -16)
console.log('ZAOJING_PACK_OK',checked.size,'verified files, native base y',base.baseY)
