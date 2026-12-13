/** CPU survey of saved projects. Run with node --import tsx
 * tests/roadbed-survey.mjs [rise/run] [play-trace summary] [output].
 * MAP_REPORTS points at the root containing the batch directories. */
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {tmpdir} from 'node:os'
import {join,dirname,resolve,relative} from 'node:path'
import {unzipSync,strFromU8} from 'fflate'
import assert from 'node:assert/strict'
import {Session,compile,readWorld,entrySlabs,worldXZ,dist,replayWalk} from '../sdk/index.ts'

const limit=Number(process.argv[2]??.18)
if(!(limit>=.02&&limit<=1))throw Error('请使用坡比，例如 0.18 表示 18%。')
const root=resolve(process.env.MAP_REPORTS??join(tmpdir(),'Zaojing-dev','reports'))
const input=resolve(process.argv[3]??join(root,'道路全程-过程批次.json'))
const output=resolve(process.argv[4]??join(root,'checks','roadbed-survey.json'))
assert.ok(input!==output&&output.endsWith('.json'))
const hash=b=>createHash('sha256').update(b).digest('hex')
const rank=values=>{
  const sorted=values.map(v=>v.grade).sort((a,b)=>a-b)
  return {p95:sorted[Math.ceil(.95*sorted.length)-1],maximum:values.reduce((a,b)=>a.grade>b.grade?a:b)}
}
function waves(rows,pitch){
  const jump=[],offset=[],turns=[],n=rows.length-1
  const k=Math.round(4/pitch),l=Math.round(1/pitch)
  let direction=0,variation=0
  for(let i=1;i<=n;i++){
    const dy=rows[i]-rows[i-1]
    variation+=Math.abs(dy)
    if(Math.abs(dy)>1e-7){
      if(direction&&Math.sign(dy)!==direction)turns.push({station:(i-1)*pitch,y:rows[i-1]})
      direction=Math.sign(dy)
    }
    if(i>=l&&i<=n-l){
      const prior=(rows[i]-rows[i-l])/(l*pitch),next=(rows[i+l]-rows[i])/(l*pitch)
      jump.push({station:i*pitch,grade:Math.abs(next-prior),prior,next})
    }
    if(i>=k&&i<=n-k)offset.push({station:i*pitch,dy:rows[i]-(rows[i-k]+rows[i+k])/2})
  }
  return {turns,variation,jump:jump.length?rank(jump):null,
    chord:offset.length?{rms:Math.sqrt(offset.reduce((s,o)=>s+o.dy**2,0)/offset.length),
      maximum:offset.reduce((a,b)=>Math.abs(a.dy)>Math.abs(b.dy)?a:b)}:null}
}
function measure(site,deck){
  const g=site.ground,{curve,width}=deck,n=Math.ceil(curve.length/.125),pitch=curve.length/n
  const rows=[],points=[],cross=[],grade=[]
  let margin=Infinity
  for(let i=0;i<=n;i++){
    const t=i/n,[x,z]=curve.at(t).point
    const y=g.roadHeight(deck,t),a=g.roadHeight(deck,t,-width/2),b=g.roadHeight(deck,t,width/2)
    margin=Math.min(margin,site.world.terrain.span/2-Math.max(Math.abs(x),Math.abs(z)))
    cross.push({grade:Math.abs(a-b)/width,station:i*pitch,xz:[x,z],left:a,right:b})
    if(i){
      const p=points[i-1]
      grade.push({grade:Math.abs(y-p[1])/pitch,station:(i-.5)*pitch,xz:[(p[0]+x)/2,(p[2]+z)/2],rise:y-p[1]})
    }
    rows.push(y)
    points.push([x,y,z])
  }
  const errors=[points,[...points].reverse()].map(pts=>replayWalk(site,{points:pts,segments:[]}).maxError)
  return {length:curve.length,pitch,margin,forward:errors[0],reverse:errors[1],
    pass:margin>=.28-1e-6&&Math.max(...errors)<=.28,ends:[rows[0],rows.at(-1)],
    waves:waves(rows,pitch),grade:rank(grade),cross:rank(cross)}
}
// Re-sample both fields at the same X/Zs. Comparing two unrelated maxima
// can hide a newly formed bank a few metres from an existing steep slope.
function banks(old,next,deck){
  const {curve,width}=deck,n=Math.ceil(curve.length/.125),pitch=curve.length/n
  const extent=Math.max(2.4,Math.min(12,width+.4))
  const result={probes:0,extent}
  for(let i=0;i<=n;i++){
    if(i%4!==0&&(n-i)%4!==0)continue
    const {point:p,right}=curve.at(i/n)
    for(const sign of [-1,1]){
      const sample=d=>{
        const side=sign*(width/2+d)
        const q=[p[0]+right[0]*side,p[1]+right[1]*side]
        return {xz:q,before:old.height(q),after:next.height(q)}
      }
      let a=sample(0)
      for(let d=.25;d<=extent;d+=.25){
        const b=sample(d)
        const before=Math.abs(b.before-a.before)*4,after=Math.abs(b.after-a.after)*4
        const grades={before,after,increase:after-before}
        for(const key of ['before','after','increase']){
          if(result[key]&&result[key][key]>=grades[key])continue
          result[key]={...grades,station:i*pitch,side:sign,fromEdge:d-.125,a,b}
        }
        result.probes++
        a=b
      }
    }
  }
  return result
}
function changes(a,b){
  const moved=[],pads=[]
  for(const old of a.objects){
    const n=b.byId.get(old.id)
    if(!n)continue
    const dy=n.position[1]-old.position[1]
    if(Math.abs(dy)>1e-6)moved.push({id:n.id,name:n.name,kind:n.body.kind,locked:n.locked,dy})
    if(n.body.kind!=='building')continue
    for(const slab of entrySlabs(n.body))for(const x of [-.5,0,.5])for(const z of [-.5,0,.5]){
      const p=worldXZ(n,[x*slab.width,slab.z+z*slab.depth])
      pads.push(Math.abs(a.ground.height(p)-b.ground.height(p)))
    }
  }
  return {moved,padSamples:pads.length,padDrift:pads.reduce((m,q)=>Math.max(m,q),0)}
}
const jobs=JSON.parse(await readFile(input,'utf8')),results=[]
for(const {batch,id} of jobs){
  const dir=resolve(root,batch,id)
  if(relative(root,dir).startsWith('..'))throw Error('工程不在测评目录内。')
  const bytes=await readFile(join(dir,'reopened.zaojing'))
  const session=new Session(JSON.parse(strFromU8(unzipSync(bytes,{filter:f=>f.name==='world.json'})['world.json'])))
  const original=session.world,site=compile(original)
  const ops=original.nodes.filter(n=>n.visible&&!n.locked&&n.snap==='surface'&&!n.position[1]&&
    n.body.kind==='path'&&n.body.use==='road'&&!n.body.height&&n.body.gradeLimit!==limit)
    .map(n=>({op:'replace',node:{...n,body:{...n.body,gradeLimit:limit}}}))
  const candidates=new Set(ops.map(op=>op.node.id))
  const roads=site.ground.decks.filter(r=>candidates.has(r.node.id)).map(r=>({id:r.node.id,name:r.node.name,before:measure(site,r)}))
  const result={batch,id,sha256:hash(bytes),roads}
  results.push(result)
  if(!ops.length)continue
  let trial,after
  try{
    const start=performance.now()
    trial=session.propose(ops,'比较道路整坡')
    after=compile(trial.world)
    result.previewAndCompileMs=performance.now()-start
  }catch(error){
    if(!(error instanceof Error)||!error.message.includes('「'))throw error
    result.error=error.message
    if(trial)session.discard(trial.id)
    assert.equal(session.world,original)
    console.log(batch,id,result.error)
    continue
  }
  Object.assign(result,changes(site,after))
  const restored=compile(readWorld(JSON.parse(JSON.stringify(trial.world))))
  for(const row of roads){
    const old=site.ground.roads.get(row.id),deck=after.ground.roads.get(row.id)
    assert.deepEqual(old.curve.points,deck.curve.points)
    assert.equal(old.width,deck.width)
    row.after=measure(after,deck)
    row.report=after.ground.roadbeds.reports.get(row.id)
    row.banks=banks(site.ground,after.ground,deck)
    assert.ok(Math.abs(row.banks.after.after-row.report.maxSideSlope)<1e-7)
    assert.deepEqual(row.report,restored.ground.roadbeds.reports.get(row.id))
    assert.ok(row.after.grade.maximum.grade<=limit+1e-6)
    assert.ok(dist(row.before.ends,row.after.ends)<1e-6)
  }
  session.discard(trial.id)
  assert.equal(session.world,original)
  console.log(batch,id,roads.map(r=>[r.after.grade.maximum.grade,r.after.cross.maximum.grade].map(v=>(100*v).toFixed(2)+'%').join(' / ')).join(', '))
}
const rows=results.flatMap(job=>job.roads),solved=rows.filter(r=>r.after)
const summary={limit,jobs:jobs.length,conflicts:results.filter(j=>j.error).length,roads:rows.length,
  solved:solved.length,bidirectionalWalk:solved.filter(r=>r.after.pass).length,
  peakGrade:Math.max(0,...solved.map(r=>r.after.grade.maximum.grade)),
  peakCross:Math.max(0,...solved.map(r=>r.after.cross.maximum.grade)),
  peakHalfCross:Math.max(0,...solved.map(r=>r.report.peakCross)),
  maxSideSlope:Math.max(0,...solved.map(r=>r.report.maxSideSlope)),
  padSamples:results.reduce((n,r)=>n+(r.padSamples??0),0),padDrift:Math.max(0,...results.map(r=>r.padDrift??0))}
const report={summary,units:'metres, grade ratios (0.18 = 18%), timing ms. Whole-project previews discarded. Per-road centre grade, full-width cross grade and both directions. Banks use 0.25 m probes outside the pavement (+1 right, -1 left) at the same coordinates for both variants. SDK CPU, no engine mesh checks.',
  waves:'Interior reversals after ignoring <= 1e-7 m rises, cumulative absolute rises, absolute break between adjoining ~1 m mean grades, midpoint deviation from an ~8 m chord.',results}
await mkdir(dirname(output),{recursive:true})
await writeFile(output,JSON.stringify(report,null,2)+'\n')
console.log(summary)
