import assert from 'node:assert/strict'
import {readFile,writeFile} from 'node:fs/promises'
import {join,relative} from 'node:path'
import {createHash} from 'node:crypto'
import {unzipSync,strFromU8} from 'fflate'
import {Session,readWorld} from '../../sdk/session.js'
import {compile,walk} from '../../sdk/compiler.js'
import {Curve,dist,horizontal,worldXZ} from '../../sdk/geometry.js'
import {checkLine,follow,pathOf,fixture,Recipe} from './recipe.js'
import {assets} from './assets.js'
import {village,seed} from './content.js'
import type {World,XYZ} from '../../sdk/model.js'

const out=process.env.RIDGE_OUT!
assert.match(out,/^C:[\\/]/i)
const sha=(data:Uint8Array)=>createHash('sha256').update(data).digest('hex')
async function read(name:string){
  const bytes=await readFile(join(out,name))
  const files=unzipSync(new Uint8Array(bytes))
  const world=readWorld(JSON.parse(strFromU8(files['world.json'])))
  for(const m of [...world.assets,...world.boards])assert.equal(sha(files['media/'+m.hash]),m.hash)
  return {world,fileSHA256:sha(bytes)}
}
function routes(w:World){
  return w.nodes.filter(n=>n.body.kind==='path'&&n.body.use==='road').map(n=>{
    const result=checkLine(w,n.id)
    assert.ok(result.reverseError<1e-5)
    return {...result,name:n.name}
  })
}
function revisionTest(w:World,id:string){
  const s=new Session(w)
  const line=pathOf(compile(w),id)
  const [x,z]=line.at(.5).point
  const preview=()=>s.propose([{op:'insert',node:{id:'qa_barrier',name:'临时障碍',body:{kind:'shape',width:2,height:3,depth:2},position:[x,0,z]}}])
  const blocked=preview()
  assert.deepEqual(s.world,w)
  assert.throws(()=>checkLine(blocked.world,id),/步行被阻/)
  s.discard(blocked.id)
  assert.deepEqual(s.world,w)
  assert.throws(()=>s.approve(blocked.id))
  s.approve(preview().id)
  assert.throws(()=>checkLine(s.world,id),/步行被阻/)
  s.approve(s.undo().id)
  assert.deepEqual(s.world,w)
  const restored=checkLine(s.world,id)
  s.approve(s.redo().id)
  assert.throws(()=>checkLine(s.world,id),/步行被阻/)
  s.approve(s.undo().id)
  assert.deepEqual(s.world,w)
  const sky=s.propose([{op:'sky',values:{haze:.71,azimuth:-w.sky.azimuth}}])
  assert.deepEqual(sky.world.nodes,w.nodes)
  assert.deepEqual(s.world,w)
  s.discard(sky.id)
  return {title:w.title,testBlock:[x,z],restored,approvedUndoRedo:true,discardedPreview:true}
}

const candidate=process.argv.includes('--candidate')
const candidateWorld=fixture(village((await assets()).items),seed,'ridge_autumn').session.world
const {world:w,fileSHA256}=candidate?{world:candidateWorld,fileSHA256:'candidate'}:await read('scene.zaojing')
// Node and Chromium may differ by an ulp in sin/cos used for ellipse points.
// Permit this exclusively on procedurally sampled polygons and still assert
// exact equality on everything else, including media hashes and route points.
const precision={changedCoordinates:0,maxErrorMetres:0}
if(!candidate){
  const regenerated=structuredClone(candidateWorld)
  regenerated.nodes.forEach(({body},i)=>{
    const archived=w.nodes[i].body
    if(!('area' in body&&body.area&&'area' in archived&&archived.area))return
    assert.equal(body.area.length,archived.area.length)
    const source=archived.area
    body.area.forEach((point,j)=>point.forEach((value,k)=>{
      const error=Math.abs(value-source[j][k])
      assert.ok(error<=1e-12)
      if(error)precision.changedCoordinates++
      precision.maxErrorMetres=Math.max(precision.maxErrorMetres,error)
      point[k]=source[j][k]
    }))
  })
  assert.deepEqual(w,regenerated)
}
const site=compile(w),road=routes(w)
assert.deepEqual(site.notes,[])
const doors=[]
for(const n of site.objects){
  const b=n.body
  if(b.kind!=='building'||b.entry==='closed')continue
  const door=new Curve([worldXZ(n,[0,b.depth/2+b.porch+1.28]),worldXZ(n,[0,b.depth/2-1.24])])
  const inbound=follow(site,door,0,door.length,43)
  const outbound=follow(site,door,door.length,0,43)
  doors.push({id:n.id,name:n.name,inbound:inbound.at(-1),outbound:outbound.at(-1)})
}
const trail=JSON.parse(await readFile(join(out,'movie/track.json'),'utf8'))
const {track,spec}=trail
assert.equal(track.length,spec.count)
const step=spec.speed/spec.fps
const measured=track.map((p:{feet:XYZ},i:number)=>{
  if(!i)return 0
  const feet=track[i-1].feet
  assert.deepEqual(walk(site,feet,p.feet[0]-feet[0],p.feet[2]-feet[2]),p.feet)
  const d=dist(horizontal(feet),horizontal(p.feet))
  assert.ok(Math.abs(d-step)<.001)
  return d
})
const reach=new Curve([[28,-61.5],[28,-55]])
const insideTower=follow(site,reach,0,reach.length,70)
const reverseTower=follow(site,reach,reach.length,0,70)
assert.ok(insideTower.at(-1)![1]>14)
// Connect a branch endpoint inside the main road to the nearest centre-line
// station. Do not assume the interpolating spline crosses its exact X/Z.
const stairs=pathOf(site,'road_east'),spine=pathOf(site,'road_south')
const junction=spine.nearest(stairs.points[0])
assert.ok(junction.distance+.28<site.ground.roads.get('road_south')!.width/2)
const approach=spine.points.filter((_,i)=>spine.lengths[i]<junction.t*spine.length-1e-5)
if(junction.distance>1e-6)approach.push(spine.at(junction.t).point)
const joined=new Curve([...approach,...stairs.points,[28,-55]],0,.25)
const sections=Math.ceil(joined.length/.12)
const north=follow(site,joined,0,joined.length,sections)
const south=follow(site,joined,joined.length,0,sections)
assert.deepEqual(north.at(-1),insideTower.at(-1))
assert.ok(dist(horizontal(south.at(-1)!),spine.points[0])<1e-5)
const mirror=new Session(w)
const table=w.nodes.find(n=>n.id==='tea1')!
const delta=.52
const moved=mirror.propose([{op:'replace',node:{...table,position:[table.position[0]+delta,table.position[1],table.position[2]]}}])
const movedSite=compile(moved.world)
for(const id of ['tea1','pot','cup','cup2']){
  const a=site.byId.get(id)!.position,b=movedSite.byId.get(id)!.position
  assert.ok(Math.abs(b[0]-a[0]-delta)<1e-6)
  assert.ok(Math.abs(b[2]-a[2])<1e-6)
}
checkLine(moved.world,'road_south')
mirror.discard(moved.id)
assert.deepEqual(mirror.world,w)
const previous=process.env.RIDGE_REFERENCE?relative(out,process.env.RIDGE_REFERENCE):'../pattern-ui03/garden.zaojing'
const existing=await read(previous)
const priorRoad=routes(existing.world)
const tests=[revisionTest(w,'road_south'),revisionTest(existing.world,priorRoad[0].id)]
assert.equal(existing.fileSHA256,(await read(previous)).fileSHA256)
// A different subject and scale. Mirroring the side of a corner must preserve
// length. A post at the original corner can only block the original bend.
const alternate=[]
for(const scale of [1,2])for(const sign of [-1,1]){
  const r=new Recipe()
  r.stage('厂区弯道')
  r.node('lane','水泥道',{kind:'path',points:[[0,12*scale],[sign*7*scale,0],[0,-12*scale]],width:2*scale,surface:'concrete'})
  r.node('post','测试柱',{kind:'shape',shape:'cylinder',width:1,height:2,depth:1},7*scale,0)
  const {session}=fixture(r.stages,105,'yard')
  const length=pathOf(compile(session.world),'lane').length
  if(sign===1)assert.throws(()=>checkLine(session.world,'lane'),/步行被阻/)
  else checkLine(session.world,'lane')
  alternate.push({scale,sign,length,blocked:sign===1})
}
assert.equal(alternate[0].length,alternate[1].length)
assert.equal(alternate[2].length,alternate[3].length)
const summary={
  fileSHA256,precision,dimensions:w.terrain.span,nodes:w.nodes.length,objects:site.objects.length,
  buildings:w.nodes.filter(n=>n.body.kind==='building').length,
  ownAssets:w.assets.map(({name,hash})=>({name,hash})),cameras:w.cameras.length,
  routes:road,doors,metres:road.reduce((total,item)=>total+item.length,0),
  tower:{entered:insideTower.at(-1),returned:reverseTower.at(-1),fromSouth:joined.length,connector:junction.distance,bothDirections:true},
  movedTable:{shiftMetresX:delta,utensils:3,restored:true},
  movie:{...spec,start:track[0].feet,end:track.at(-1).feet,metres:measured.reduce((a:number,b:number)=>a+b,0),
    seconds:track.length/spec.fps,elapsed:trail.elapsedSec,averageFramesPerSecond:track.length/trail.elapsedSec},
  regression:tests,readOnlySource:existing.fileSHA256,alternate
}
console.log(JSON.stringify(summary,null,2))
await writeFile(join(out,candidate?'candidate.json':'checks.json'),JSON.stringify(summary,null,2))
