import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {sha} from '../pack.mjs'
import assert from 'node:assert/strict'

// Only the local reproduction harness knows the two existing archival jobs.
const source='retreat/world-1opy8km6',fit='holdfit/check-RD4J1b',native='holdhost/play-uqau3gyg'
const measured=[
  ['measure-32ev25z8','30b64ceace6f8339f1e3120c0a1e2a88b9a2e8341fb096a3aac29581767ed09e'],
  ['measure-_7lumxom','e339dcd24f31399b886574a593995833e70577c83d201c83870e0c7716656a3f']
]
export async function sample(base,i){
  const file=(dir,name)=>readFile(join(base,dir,name))
  const receipt=JSON.parse(await file(fit,'binding.json'))[i]
  const bytes=await file(source,i+'.directorpack')
  const data={plan:await file(fit,i+'.plan.json'),scan:await file(fit,i+'.scan.json'),
    states:await file(source,i+'.states.json'),observed:await file(native,measured[i][0]+'/'+i+'.measure.json')}
  receipt.states=JSON.parse(data.plan).states
  receipt.observed=measured[i][1]
  const check=JSON.parse(data.observed)
  assert.equal(await sha(await file(native,i+'.states.json')),check.states)
  assert.equal(await sha(await file(native,i+'.diff.bin')),check.diff)
  assert.equal(await sha(data.observed),receipt.observed)
  return {bytes,receipt,data}
}
