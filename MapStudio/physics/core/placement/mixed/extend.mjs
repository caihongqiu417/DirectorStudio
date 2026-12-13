// Non-destructive extension of the recorded dock take. Use only actual BVH
// samples and retain the first 48 incoming frames byte-for-byte as JSON.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFile,writeFile,mkdtemp} from 'node:fs/promises'
import {join} from 'node:path'
import {homedir} from 'node:os'
import {actors,scene,createTake,createSession} from '../../../index.mjs'
import {reblock} from '../index.mjs'

const base=process.env.ZAOJING_REVIEW??join(homedir(),'Documents/ZaojingReview')
const dir=join(base,'CinePhysics-1213/core/placement/mixed')
const src=process.argv[2]??join(dir,'run-WeDH5I')
const out=await mkdtemp(join(dir,'long-'))
console.log(out)
const load=async (d,file)=>JSON.parse(await readFile(join(d,file+'.json'),'utf8'))
const save=(file,data)=>writeFile(join(out,file+'.json'),JSON.stringify(data))
const hash=obj=>createHash('sha256').update(JSON.stringify(obj)).digest('hex')
const input=await load(src,'original.take'),previous=await load(src,'moved.take')
const {actor:id,config}=await load(src,'report')
const raw=await readFile(new URL('../../../../../Assets/StreamingAssets/Locomotion/82_08.bvh',import.meta.url))
const {fps}=input,n=input.frames.length
const clip=actors.readBVH(raw.toString(),fps,undefined,{startFrame:1080,hz:120})
assert.equal(n,48)
const pose=frame=>frame.actors.find(a=>a.id===id)
const shift=pose(input.frames[0]).joints.Pelvis.map((v,k)=>v-clip.samples[0].Pelvis[k])
const point=p=>p.map((v,k)=>v+shift[k])
const step=(p,q)=>p.map((v,k)=>v-q[k])
const distance=(p,q)=>Math.hypot(...step(p,q))
const take=structuredClone(input)
let worst=0
for(const [i,sample] of clip.samples.entries()){
  const joints=Object.fromEntries(Object.entries(sample).map(([k,p])=>[k,point(p)]))
  if(i<n){
    const a=pose(input.frames[i])
    assert.deepEqual(a.rotations,clip.rotations[i])
    for(const [k,v] of Object.entries(joints))worst=Math.max(worst,distance(v,a.joints[k]))
  }else take.frames.push({actors:[{id,joints,rotations:clip.rotations[i]}],events:[]})
}
assert.ok(worst<1e-10)
const sys=take.systems
const s=sys.environment.surfaces.find(s=>s.kind==='water')
const old=[...s.bounds],width=old[2]-old[0],dx=width/Math.ceil(width/s.cell)
const pad=32*dx
// Extend to the right only. One field, unchanged cell pitch, no second seam.
s.bounds[2]+=pad
const bed=sys.scene.layer.edits.find(e=>e.id==='@terrain').proxies[0]
const shape=sys.rigid.bodies.find(b=>b.id==='@terrain').shapes[0]
assert.deepEqual(shape.offset,bed.local)
assert.deepEqual(shape.size,bed.size)
assert.ok(Math.abs(shape.size[0]-width)<1e-10)
for(const [box,c] of [[bed,bed.local],[shape,shape.offset]]){
  box.size[0]+=pad
  c[0]+=pad/2
}
const floor=sys.actors.floor
assert.ok(Math.abs(shape.offset[1]+shape.size[1]/2-floor)<1e-10)
const track=sys.actors.tracks[id]
track.contacts=actors.analyzeTrack(take.frames.map(f=>pose(f).joints),{
  fps,floor,rig:track.rig,surfaces:sys.actors.surfaces}).contacts
const source={name:'82_08.bvh',sha256:createHash('sha256').update(raw).digest('hex'),hz:clip.hz,
  total:clip.sourceFrames,start:clip.startFrame,end:clip.mapping.at(-1).sourceFrame,
  stride:clip.stride,fps,length:take.frames.length,oldFrames:n,verifiedPoseError:worst,shift}
take.metadata.extension={source,oldBounds:old,bounds:s.bounds,bed:'local-level-proxy',floor}
const moved=reblock(take,{id,offset:config.move}).project
assert.equal(hash(take.frames.slice(0,n)),hash(input.frames))
assert.equal(hash(moved.frames.slice(0,n)),hash(previous.frames))
const map=await scene.loadScene(join(base,'dock-shift01/dressed.zaojing'),{exchangePath:join(base,'engines/dock-v2/exchange')})
assert.equal(map.revision,take.metadata.sceneBase)
const terrain=map.bodies.find(b=>b.kind==='terrain')
const report={source,actor:id,config,oldBounds:old,bounds:s.bounds,extensionMetres:pad,floor,move:config.move,results:{}}
const mean=pts=>[0,1,2].map(k=>pts.reduce((v,p)=>v+p[k],0)/pts.length)
const max=values=>Math.max(...values)
const margin=([x,,z],b)=>Math.min(x-b[0],b[2]-x,z-b[1],b[3]-z)
async function run(key,project){
  await save(key+'.take',project)
  const parsed=await load(out,key+'.take')
  assert.equal(hash(parsed),hash(project))
  const timeline=createTake(parsed)
  const rows=[],digests=[],terrainChecks=[]
  const vertices=sys.cloth.items[0].vertices
  const bottom=vertices.map((v,i)=>[v[1],i]).filter(([y])=>y===Math.min(...vertices.map(p=>p[1]))).map(a=>a[1])
  const rest=bottom.map(k=>vertices[k])
  try{
    for(let t=0;t<timeline.length;t++){
      const f=timeline.at(t),j=pose(f).joints,c=f.channels.cloth.items[0],m=c.metrics
      const edge=bottom.map(k=>c.vertices[k])
      const center=mean(edge)
      const prev=rows.at(-1)
      const feet=['LeftFoot','RightFoot','LeftToes','RightToes'].map(k=>j[k])
      const field=f.channels.environment.surfaces.find(w=>w.id===s.id)
      assert.ok(field.height.length===field.nx*field.nz&&Math.abs(field.dx-dx)<1e-9)
      if(key!=='undo'&&t>=n&&(t%8===0||t===timeline.length-1)){
        const x=mean(feet)[0],z=mean(feet)[2]
        const y=scene.surfaceQuery(map,terrain,{point:[x,20,z],direction:[0,-1,0]}).point[1]
        terrainChecks.push({tick:t,x,z,terrainY:y,proxyAboveTerrain:floor-y})
      }
      const active=f.channels.actors.find(a=>a.id===id).contacts.filter(c=>c.kind==='foot'&&c.weight===1)
      rows.push({tick:t,source:clip.mapping[t].sourceFrame,center,edge,
        oldMargin:Math.min(...feet.map(p=>margin(p,old))),margin:Math.min(...feet.map(p=>margin(p,s.bounds))),
        pinGap:max([0,...active.map(c=>Math.abs(c.gap))]),
        hits:m.hits,touching:m.touching,limited:f.channels.cloth.limited,
        speed:prev?fps*distance(center,prev.center):0,
        maxSpeed:prev?fps*max(edge.map((p,k)=>distance(p,prev.edge[k]))):0,
        displacement:max(edge.map((p,k)=>distance(p,rest[k]))),
        apex:f.channels.rigid.joints[0].value,
        gate:f.channels.rigid.contacts.some(c=>[c.a,c.b].includes('gate')&&c.impulse>1e-7),
        box:f.channels.rigid.contacts.some(c=>[c.a,c.b].includes(project.dynamicIds[0])&&
          f.channels.rigid.proxies.some(p=>p.id===c.a||p.id===c.b)&&c.impulse>1e-7)})
      digests.push(hash(f))
    }
    const checks=[n,n-1,timeline.length-1,0]
    for(const t of checks)assert.equal(hash(timeline.at(t)),digests[t])
    const hits=rows.filter(r=>r.hits.length),last=rows.at(-1)
    const summary={hash:hash(digests),prefix:hash(parsed.frames.slice(0,n)),checks,
      first:hits[0]?.tick??null,last:hits.at(-1)?.tick??null,
      separated:hits.length?hits.at(-1).tick+1:null,contactCount:hits.length,
      firstGate:rows.find(r=>r.gate)?.tick??null,firstBox:rows.find(r=>r.box)?.tick??null,
      firstOutsideOld:rows.find(r=>r.oldMargin<0)?.tick??null,minMargin:Math.min(...rows.map(r=>r.margin)),
      maxFootPinGapMM:max(rows.map(r=>r.pinGap))*1000,
      maxTipMM:max(rows.map(r=>r.displacement))*1000,finalTipMM:last.displacement*1000,
      finalSpeed:last.speed,finalMaxSpeed:last.maxSpeed,limited:rows.filter(r=>r.limited).length,
      sampledBedMismatchMM:terrainChecks.length?max(terrainChecks.map(p=>Math.abs(p.proxyAboveTerrain)))*1000:null,terrainChecks}
    assert.ok(summary.minMargin>.045)
    report.results[key]=summary
    console.log(key,JSON.stringify({...summary,terrainChecks:undefined}))
    await save(key+'.trace',rows)
    return rows
  }finally{timeline.dispose()}
}
const session=createSession(take)
const a=await run('original',session.project)
const candidate=session.propose(moved)
const b=await run('moved',candidate.project)
session.approve(candidate.id)
const undo=session.undo()
await run('undo',undo.project)
session.approve(undo.id)
const {original:o,moved:m,undo:u}=report.results
assert.equal(o.hash,u.hash)
assert.ok(o.last<a.length-1&&o.first>0&&m.first===null)
assert.equal(hash(input),hash(await load(src,'original.take')))
assert.equal(hash(previous),hash(await load(src,'moved.take')))
// Remove the hanging strip's own gravitational extension with the untouched
// control. Measure each corresponding node before taking the edge maximum.
const excursion=a.map((row,t)=>max(row.edge.map((p,k)=>distance(p,b[t].edge[k]))))
const peak=max(excursion),final=excursion.at(-1)
const delta=a.map((row,t)=>step(row.center,b[t].center))
const vertical=delta.map(p=>1000*p[1]),horizontal=delta.map(p=>1000*Math.hypot(p[0],p[2]))
const midpoint={peakLiftMM:max(vertical),peakLiftTick:vertical.indexOf(max(vertical)),
  finalLiftMM:vertical.at(-1),dropMM:max(vertical)-vertical.at(-1),
  peakSideMM:max(horizontal),finalSideMM:horizontal.at(-1)}
report.recovery={peakTick:excursion.indexOf(peak),peakMM:peak*1000,endMM:final*1000,
  midpoint,
  recoveredMM:(peak-final)*1000,percent:100*(1-final/peak),
  lastHalfSecondMaxMM:1000*max(excursion.slice(-fps/2)),lastHalfSecondSpeed:max(a.slice(-fps/2).map(r=>r.maxSpeed)),
  afterContactSeconds:(a.length-1-o.last)/fps}
console.log('recovery',report.recovery)
await save('report',report)
