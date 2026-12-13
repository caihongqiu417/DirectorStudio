/** Compare the same inputs and station counts. Keep infeasible candidate
 * worlds and their relief changes out of the paired sample. */
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'

const [dir,tag,original,graded,oldMesh]=process.argv.slice(2)
const file=t=>{
  assert.match(t,/^[a-z0-9-]+$/)
  return join(dir,'grade-mesh-'+t+'.json')
}
const load=t=>JSON.parse(readFileSync(file(t)))
const a=load(original),b=load(graded),before=oldMesh?load(oldMesh):undefined
assert.equal(a.mode,'source')
assert.ok(+b.mode>0)
assert.deepEqual(a.hashes,b.hashes)
const samples=doc=>doc.results.map(r=>[r.key,r.sha])
assert.deepEqual(samples(a),samples(b))
if(before)assert.deepEqual(samples(before),samples(a))
function describe(cases){
  const roads=cases.flatMap(c=>c.roads??[])
  const maximum=k=>Math.max(...roads.map(r=>r[k].maximum?.value??0))
  const sum=f=>roads.reduce((n,r)=>n+f(r),0)
  const count=Object.fromEntries(Object.keys(roads[0].counts).map(key=>[key,sum(r=>r.counts[key])]))
  const vegetation=Object.fromEntries(['roots','missing','insideRoad','floating'].map(key=>[key,cases.reduce((n,r)=>n+(r.vegetation?.[key]??0),0)]))
  return {cases:cases.length,roads:roads.length,count,vegetation,
    centerMisses:sum(r=>r.misses.filter(m=>m.offsetM===0).length),centerSeam:maximum('centerSeam'),
    sampledSupports:sum(r=>r.floorError.n),floorError:maximum('floorError'),asphaltError:maximum('asphaltError'),
    kerbN:sum(r=>r.kerbError.n),kerbError:maximum('kerbError'),terrainError:maximum('terrainError'),vergeError:maximum('vergeError'),
    minGap:Math.min(...roads.map(r=>r.meshGap.minimum.value)),maxGap:maximum('meshGap'),triangles:sum(r=>r.triangles)}
}
function group(select){
  const source=a.results.filter(select),fit=b.results.filter(select),works=fit.filter(x=>x.roads)
  assert.ok(source.length&&works.length)
  const comparable=source.filter(x=>works.some(j=>j.key===x.key))
  const perCase=works.map((row,i)=>{
    const initial=comparable[i]
    assert.deepEqual(initial.roads.map(r=>[r.id,r.length,r.width,r.pitch,r.counts.probes]),
      row.roads.map(r=>[r.id,r.length,r.width,r.pitch,r.counts.probes]))
    return {key:row.key,source:describe([initial]),graded:describe([row])}
  })
  return {before:before&&describe(before.results.filter(select)),currentAll:describe(source),paired:{source:describe(comparable),graded:describe(works)},
    conflicts:fit.filter(x=>x.conflict),perCase}
}
const units='Metres; maxima over paired sampled successes only. centerSeam = absolute Y difference 0.1 mm across centre. Double-sided CPU rays on production terrain, road, kerb, static grass roots. Nominal deck lift 55 mm. Ground above surface >0.1 mm and clearance >100 mm counted. Neither is a real-world road design standard. No GPUs, native host physics or dynamic grass. Older saved entries may repeat across batches.'
const detail={units,original,graded,oldMesh,limit:+b.mode,hashes:b.hashes,
  saved:group(c=>!c.key.startsWith('test/')),synthetic:group(c=>c.key.startsWith('test/'))}
writeFileSync(file(tag),JSON.stringify(detail,null,2),{flag:'wx'})
for(const g of [detail.saved,detail.synthetic])console.log({before:g.before,current:g.currentAll,paired:g.paired})
