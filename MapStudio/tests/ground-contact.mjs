/** Run after the SDK is built. No browser, image decode or engine is needed.
 * MAP_REPORTS=<review root> node tests/ground-contact.mjs
 * Optional arguments are the source .zaojing file and the output .json file.
 * Rehearse approval and undo entirely in memory. Never save over the input. */
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {basename,dirname,join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {unzipSync,strFromU8} from 'fflate'
import {Session,compile,entrySlabs,worldXZ,readWorld,buildNavigation,replayWalk} from '../dist/sdk/index.js'

const reports=process.env.MAP_REPORTS||join(tmpdir(),'Zaojing-dev','reports')
const file=resolve(process.argv[2]??join(reports,'dock-portal02','reopened.zaojing'))
const output=resolve(process.argv[3]??join(reports,'checks','dock-grade-entries.json'))
assert.ok(/\.zaojing$/i.test(file)&&/\.json$/i.test(output))
const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
const bytes=await readFile(file)
const doc=JSON.parse(strFromU8(unzipSync(bytes,{filter:f=>f.name==='world.json'})['world.json']))
const session=new Session(doc),original=session.world
assert.ok(!original.terrain.gradeEntries,'请提供尚未开启入口整地的旧工程。')
assert.equal(original.terrain.gradeEntries,doc.terrain.gradeEntries)
const files=['model','session','land','structure','compiler','prop-bounds','navigation']
const sdk={}
for(const name of files)sdk[name+'.js']=hash(await readFile(new URL('../dist/sdk/'+name+'.js',import.meta.url)))
const paths=[]
for(const name of ['passage.json','road.json']){
  const raw=await readFile(join(dirname(file),name)).catch(e=>{if(e.code!=='ENOENT')throw e})
  if(!raw)continue
  const {data,rules}=JSON.parse(raw.toString())
  if(data.worldId===original.id)paths.push({name,data,rules})
}
const round=x=>Number(x.toFixed(8))

function analyse(world){
  const site=compile(world)
  const treads=[],platforms=[],props=[]
  for(const n of site.objects){
    const [x,y,z]=n.position
    if(n.body.kind==='prop'){
      const floor=site.ground.floor([x,z])
      props.push({id:n.id,name:n.name,y:round(y),floor:round(floor),aboveFloor:round(y-floor)})
    }
    if(n.body.kind!=='building')continue
    const slabs=entrySlabs(n.body)
    for(const [index,s] of slabs.entries()){
      const top=y+s.top*n.scale[1],bottom=top-s.height*n.scale[1]
      const lines=index?[['middle',s.z],['nose',s.z+Math.sign(s.z)*s.depth/2]]:
        [['front',s.depth/2],['middle',0],['back',-s.depth/2]]
      for(const [line,v] of lines)for(const [point,u] of [['left',-s.width/2],['center',0],['right',s.width/2]]){
        const p=worldXZ(n,[u,v]),terrain=site.ground.height(p)
        const row={id:n.id,name:n.name,index,line,point,xz:p.map(round),
          terrain:round(terrain),terrainAboveBase:round(terrain-y),top:round(top),
          buriedTop:round(Math.max(0,terrain-top)),floor:round(site.ground.floor(p))}
        if(index)treads.push({...row,side:s.z>0?'front':'back',level:index%2?'upper':'lower',
          bottom:round(bottom),airBelow:round(Math.max(0,bottom-terrain)),embed:round(Math.max(0,terrain-bottom))})
        else platforms.push(row)
      }
    }
  }
  assert.ok(treads.length>0,'工程里没有可测的台阶。')
  const summary={samples:treads.length,airGaps:treads.filter(t=>t.airBelow>0).length,
    maxAirBelow:treads.reduce((m,t)=>Math.max(m,t.airBelow),0),
    buriedTops:treads.filter(t=>t.buriedTop>0).length,
    maxBuriedTop:treads.reduce((m,t)=>Math.max(m,t.buriedTop),0),
    maxPlatformTerrainDelta:platforms.reduce((m,t)=>Math.max(m,Math.abs(t.terrainAboveBase)),0)}
  const routes=paths.map(({name,data,rules})=>{
    const graph=buildNavigation(site,data,rules)
    function run(from,to){
      const route=graph.route(from,to)
      if(!route)return {from,to,pass:false}
      const walk=replayWalk(site,route,rules)
      return {from,to,pass:true,length:route.length,minWidth:route.minWidth,minHeadroom:route.minHeadroom,
        maxError:walk.maxError,skipped:walk.skipped}
    }
    const [a,b]=data.markers
    return {name,forward:run(a.id,b.id),reverse:run(b.id,a.id)}
  })
  return {summary,routes,treads,platforms,props}
}

const before=analyse(original)
assert.deepEqual(analyse(readWorld({...original,terrain:{...original.terrain,gradeEntries:false}})),before)
const preview=()=>session.propose([{op:'terrain',values:{gradeEntries:true}}],'入口整地')
const trial=preview()
assert.deepEqual(trial.diff,{fields:['terrain'],added:[],modified:[],removed:[]})
assert.deepEqual(trial.world.nodes,original.nodes)
assert.equal(trial.world.terrain.gradeEntries,true)
assert.equal(session.world,original)
const graded=analyse(trial.world)
session.discard(trial.id)
assert.equal(session.world,original)
const approved=session.approve(preview().id)
assert.deepEqual(analyse(readWorld(JSON.parse(JSON.stringify(approved)))),graded)
const undo=session.undo()
assert.equal(session.world,approved)
assert.equal(session.approve(undo.id),original)
assert.deepEqual(analyse(session.world),before)
assert.equal(hash(await readFile(file)),hash(bytes))
const positions=new Map(before.props.map(p=>[p.id,p]))
const changes=graded.props.flatMap(p=>{
  const previous=positions.get(p.id)
  const dy=round(p.y-previous.y)
  return Math.abs(dy)<1e-6?[]:[{id:p.id,name:p.name,dy,aboveFloorBefore:previous.aboveFloor,aboveFloorAfter:p.aboveFloor}]
})
const result={version:1,source:basename(dirname(file))+'/'+basename(file),sourceSHA256:hash(bytes),sdk,
  units:'m',method:'Same dist/sdk. Compare unchanged legacy terrain with a gradeEntries=true preview. Left/right are local -X/+X. Middle and outer nose use exact edges. SDK analytic terrain, not rendered triangles. Positive embed is intentional. aboveFloor is relative to the walking surface, not furniture.',
  checks:{legacyGradeEntries:original.terrain.gradeEntries??null,explicitFalseMatches:true,preview:trial.diff,
    discarded:true,approvedReloadMatches:true,undoRestored:true,sourceUnchanged:true},
  before,graded,propPositionChanges:changes}
await mkdir(dirname(output),{recursive:true})
await writeFile(output,JSON.stringify(result,null,2)+'\n')
console.log(output,JSON.stringify({before:before.summary,graded:graded.summary,changedProps:changes.length}))
