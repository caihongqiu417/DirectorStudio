import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {planHold} from './index.mjs'
import assert from 'node:assert/strict'

const base=resolve(process.argv[2])
const out=mkdtempSync(join(base,'holdfit','mirror-'))
const read=(...parts)=>JSON.parse(readFileSync(join(base,...parts)))
// The change of basis swaps horizontal sign. Keep the two world spaces explicit.
const native=([x,y,z])=>[1.5-x,y+.375,z-2]
const sdk=([x,y,z])=>[-1.5-x,y+.375,z-2]
const reflect=([x,y,z])=>[-x,y,z]

for(const k of ['0','1']) {
  const data=read('releaseaudit','review-GEXRmn',k+'.retreat.evidence.json')
  const plan=read('holdfit',process.argv[3],k+'.plan.json')
  assert.equal(plan.copy,data.copy)
  const remap=[3,2,1,0,4]
  data.order=['A.Right','A.Left','B.Right','B.Left','prop:mirror']
  for(const [key,[a,b]] of Object.entries(data.rolePairs)) {
    const r=remap[a],s=remap[b]
    data.rolePairs[key]=r<s?[r,s]:[s,r]
    for(const row of data.rows) {
      const m=row.distances[key]
      if(!m.witness)continue
      if(r>s)m.witness.reverse()
      for(const face of m.witness) {
        face.material='renamed'
        face.vertices=face.vertices.map(native)
      }
    }
  }
  const positions=plan.frames.map(f=>sdk(f.position))
  const reverse=planHold(data,{positions})
  const error=Math.max(...reverse.frames.map((f,i)=>{
    const expected=reflect(plan.frames[i].delta)
    return Math.hypot(...f.delta.map((x,j)=>x-expected[j]))*1000
  }))
  assert(error<1e-7)
  const result={synthetic:true,source:plan.copy,errorMm:error,remap,
    rows:reverse.frames.map(({tick,position,delta})=>({tick,position,delta}))}
  writeFileSync(join(out,k+'.mirror.json'),JSON.stringify(result),{flag:'wx'})
}
console.log(out)
