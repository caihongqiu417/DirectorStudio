// node --import tsx tests/playability/street-closures.mjs <after directory>
import {strict as assert} from 'node:assert'
import {readFile,writeFile,mkdtemp} from 'node:fs/promises'
import {dirname,join,resolve} from 'node:path'
import {TextureLoader,Texture} from 'three'
import {Session,compile,walker} from '../../sdk/index.ts'
import {evaluatePlaySpace} from '../../sdk/playability/index.ts'
import {restoreProbe,twoPoints} from '../../app/playability/probe.ts'

const input=resolve(process.argv[2])
const out=await mkdtemp(join(dirname(input),'closures-'))
console.log(out)
// Archive I/O only. No GPU or image data required to open this project.
const load=TextureLoader.prototype.load
const {openProject,saveProject}=await (async()=>{
  TextureLoader.prototype.load=()=>new Texture()
  try{return await import('../../app/files.ts')}finally{TextureLoader.prototype.load=load}
})()
const open=async path=>openProject(new File([await readFile(path)],'street.zaojing'))
const {world,media}=await open(join(input,'street.zaojing'))
const {pins,options}=restoreProbe(world,JSON.parse(await readFile(join(input,'streets.json'),'utf8')))
assert.ok(options.alongRoads)
const session=new Session(world)
const readings=[]
async function measure(w,name,expected){
  const rules=twoPoints(w,pins,options)
  const report=evaluatePlaySpace(compile(w),rules)
  for(const route of report.routes){
    assert.equal(route.directFailure?.blocker,'crate')
    if(!expected){assert.equal(route.journey,null);continue}
    assert.ok(route.journey.segments.some(s=>s.source===expected))
    assert.ok(route.walk.maxError<.0001)
  }
  const [a,b]=report.routes
  if(expected)assert.ok(Math.abs(a.journey.length-b.journey.length)<.0001)
  const row={name,lengthM:a.journey?.length??null,minWidthM:a.journey?.minWidth,
    maxSlopeDeg:a.journey?.maxSlope,bothWays:report.routes.map(r=>r.walk?.maxError??null),
    streets:[...new Set(a.journey?.segments.filter(s=>s.kind==='path').map(s=>s.source))]}
  readings.push(row)
  if(name==='garden')await writeFile(join(out,'garden.json'),JSON.stringify({rules,options,report}))
  return row
}
function closeRoad(id){
  const r=compile(session.world).ground.roads.get(id)
  const {point:[x,z],yaw}=r.curve.at(.5)
  return session.propose([{op:'insert',node:{id:'temporary-'+id,name:r.node.name+'上的路障',
    position:[x,0,z],rotation:[0,yaw,0],body:{kind:'shape',shape:'box',surface:'wood',
      height:walker.height,width:r.width+2*walker.radius,depth:.7}}}],'封闭'+r.node.name)
}
const original=await measure(world,'back','back-lane')
const change=closeRoad('back-lane')
const detour=await measure(change.world,'preview','garden-road')
assert.ok(detour.lengthM>original.lengthM)
// The test confirms only this first closure, then reopens its archive.
const committed=session.approve(change.id)
const file=join(out,'garden.zaojing')
await writeFile(file,new Uint8Array(await (await saveProject(committed,media)).arrayBuffer()))
const reopened=await open(file)
assert.deepEqual(reopened.world,committed)
await measure(reopened.world,'garden','garden-road')
const blocked=closeRoad('garden-road')
await measure(blocked.world,'cut',null)
session.discard(blocked.id)
assert.deepEqual(session.world,committed)
const restored=await measure(session.world,'discard','garden-road')
assert.equal(restored.lengthM,detour.lengthM)
await writeFile(join(out,'checks.json'),JSON.stringify(readings,null,2))
console.log(readings)
