/** Recheck archived SDK traversal and generate identical host-space test inputs.
 * Run on the exact authored exchange, not the current editor's live document. */
import {readFile, writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {readExchange, readWorld, compile, buildNavigation} from '../dist/sdk/index.js'

const [dir, report, output] = process.argv.slice(2)
const load = async (file,hash)=>{
  const bytes=await readFile(file)
  if(hash)assert.equal(createHash('sha256').update(bytes).digest('hex'),hash)
  return JSON.parse(bytes)
}
const doc=readExchange(await load(join(dir,'manifest.json')))
const site=compile(readWorld(await load(join(dir,'world.json'),doc.worldSHA256)))
const src=await load(report)
const nav=await load(join(dir,'navigation.json'),doc.navigationSHA256)
assert.deepEqual(nav,src.data)
const graph=buildNavigation(site,nav,src.rules)
const endpoints=[src.from,src.to].map(p=>doc.markers.find(m=>m.translation.every((v,i)=>Math.abs(v-p[i])<1e-6)).id)
const result=graph.route(...endpoints)
assert.deepEqual(JSON.parse(JSON.stringify(result.points)),src.forward.points)
assert.equal(doc.id,nav.worldId)
const {radius,height,step}=src.rules
const {minWidth,minHeadroom}=result
assert(minWidth>0&&Number.isFinite(minWidth)&&minHeadroom>0&&Number.isFinite(minHeadroom),
  'This probe expects a bounded bottleneck and a finite ceiling')
const tests=[{name:'body',radius,height},
  {name:'wide',radius:minWidth*.75,height:Math.max(height,minWidth*1.5)},
  {name:'tall',radius,height:minHeadroom*1.1}]
for(const test of tests){
  const candidate=buildNavigation(site,nav,{...src.rules,radius:test.radius,height:test.height})
  const journey=candidate.route(...endpoints)
  test.sdkPass=!!journey
  test.sdkReject=candidate.rejections
}
const points=result.points.map(([x,y,z],i,list)=>{
  const a=list[Math.max(i-1,0)],b=list[Math.min(i+1,list.length-1)]
  const dx=b[0]-a[0],dz=b[2]-a[2],length=Math.hypot(dx,dz)
  assert(length>0)
  return {x,y,z,right:{x:-dz/length,y:0,z:dx/length}}
})
const grid=[],cells=17,span=doc.terrain.span
for(let j=0;j<cells;j++)for(let i=0;i<cells;i++){
  const x=((i+.5)/cells-.5)*span,z=((j+.5)/cells-.5)*span
  grid.push({x,y:site.ground.height([x,z]),z})
}
const profile={worldId:doc.id,start:endpoints[0],end:endpoints[1],step,radius,height,
  minWidth,minHeadroom,points,grid,tests}
await writeFile(output,JSON.stringify(profile,null,2),{flag:'wx'})
console.log('ZAOJING_PROBES',points.length,grid.length,tests)
