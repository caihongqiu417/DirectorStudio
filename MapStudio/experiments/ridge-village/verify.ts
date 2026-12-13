import assert from 'node:assert/strict'
import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {unzipSync,strFromU8} from 'fflate'
import {Session,readWorld} from '../../sdk/session.js'
import {compile,walk} from '../../sdk/compiler.js'
import {Curve,dist,horizontal} from '../../sdk/geometry.js'
import {checkLine,follow,pathOf} from './recipe.js'
import type {World,XYZ,XZ} from '../../sdk/model.js'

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

const {world:w,fileSHA256}=await read('scene.zaojing')
const site=compile(w),road=routes(w)
assert.deepEqual(site.notes,[])
const trail=JSON.parse(await readFile(join(out,'walk/track.json'),'utf8'))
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
const existing=await read('../pattern-ui03/garden.zaojing')
const priorRoad=routes(existing.world)
const tests=[revisionTest(w,'road_south'),revisionTest(existing.world,priorRoad[0].id)]
assert.equal(existing.fileSHA256,(await read('../pattern-ui03/garden.zaojing')).fileSHA256)
const summary={
  fileSHA256,dimensions:w.terrain.span,nodes:w.nodes.length,objects:site.objects.length,
  buildings:w.nodes.filter(n=>n.body.kind==='building').length,
  ownAssets:w.assets.map(({name,hash})=>({name,hash})),cameras:w.cameras.length,
  routes:road,metres:road.reduce((total,item)=>total+item.length,0),
  tower:{entered:insideTower.at(-1),returned:reverseTower.at(-1)},
  movedTable:{shiftMetresX:delta,utensils:3,restored:true},
  movie:{...spec,start:track[0].feet,end:track.at(-1).feet,metres:measured.reduce((a:number,b:number)=>a+b,0),
    seconds:track.length/spec.fps,elapsed:trail.elapsedSec,averageFramesPerSecond:track.length/trail.elapsedSec},
  regression:tests,readOnlySource:existing.fileSHA256
}
console.log(JSON.stringify(summary,null,2))
await writeFile(join(out,'checks.json'),JSON.stringify(summary,null,2))
