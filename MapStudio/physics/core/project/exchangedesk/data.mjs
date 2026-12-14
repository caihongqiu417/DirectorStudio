import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {load,reviewSet} from '../exchange/load.mjs'
import {sha} from '../pack.mjs'
import assert from 'node:assert/strict'

// Labels, IDs and digests identify local fixtures only. No fitting depends on them.
const originals=[
  ['罗盘','3361c32d97f6c9ebe8928d37535a6961bdcbe1195210698f342f9a88fe88e1e7'],
  ['青釉杯','b49b6003d6c625cd5ed26519a25412aa1640db9f50299392cc6a21bb71c38d0a']
]
const release=[
  'cc5a5236f0b51cafbe14bc5da9ea67260a3616c45b40cfad9a36c512ef7056b8',
  '883c6e6262be81cf960001aaf257ab1ab8672516079d9dc45e2f87e5b55e44a6'
]
export const selections={second:reviewSet,third:{
  host:'host-h1j4nwdn',series:'series-k_rxxh_p',film:'film-bjbt0ch0',
  records:'467e6dc82a80fafe6058a6d77c8cfcb95035323e1ff3ab7d709960c871cd31e4',
  movies:'bc8692b54b71f920af32112e70c71af409794fe3bc50f476ca76bc30ec6fb4bb'
}}

const materials={
  third:['surface-0159fcbdcc/checked-rr7h3nuc','0697d16a9afa2ace570a462715fa4b6875d8b5874857cc0a35c695b63712a21d'],
  second:['surface-d2486c1140/checked-ppqs2dd_','ce1b7200bd9ece45515b6e023c737a5cf19f083501ca66d28e3ed60299b83d36']
}
// In these signed scans both active hands have exactly two materials, skin and glove.
// Take the nearest point of each material across every component of the prop.
function distances(scan,report){
  assert.equal(scan.source,report.receipt.copy)
  assert.equal(scan.frame,report.receipt.frame)
  assert(Object.values(scan.channels).every(c=>!c.strict&&!c.between&&!c.unknown&&!c.unsure))
  return ['giver','receiver'].map(role=>{
    const group=report.summary.roles[role]
    assert.equal(scan.hands[group].role,role)
    const values=scan.materials.filter(m=>m.group===group).map(m=>Math.min(...scan.split.filter(x=>
      x.left.group===group&&x.left.name===m.name&&x.right.group===scan.hands.length).map(x=>x.cueMm)))
    assert(values.length===2&&values.every(Number.isFinite))
    assert(Math.abs(Math.min(...values)-report.rows[scan.frame].hands[group].skinMm)<.001)
    return Math.max(...values)
  })
}
export async function prepare(home,selection){
  if(selection==='both'){
    const a=await prepare(home,'third'),b=await prepare(home,'second')
    assert.deepEqual(a.map(j=>j.seal.original),b.map(j=>j.seal.original))
    return [...a,...b]
  }
  assert(Object.hasOwn(selections,selection))
  const [dir,digestOfScan]=materials[selection]
  const bytes=await readFile(join(home,'palmcheck',dir,'summary.json'))
  assert.equal(await sha(bytes),digestOfScan)
  const split=JSON.parse(bytes)
  const work=await load(home,selections[selection])
  assert.equal(work.length,originals.length)
  const result=[]
  for(const [i,{input,seal,clips}] of work.entries()){
    const [label,digest]=originals[i]
    const raw=await readFile(join(home,'exchangecheck/report-ysqnhh_f',i+'.json'))
    assert.equal(await sha(raw),digest)
    const baseline=JSON.parse(raw)
    assert.deepEqual(baseline.receipt,input.evidence.compare.original)
    assert.deepEqual(baseline.summary.handOrder,input.evidence.report.summary.handOrder)
    assert.deepEqual(baseline.summary.roles,input.evidence.report.summary.roles)
    assert.equal(baseline.rows.length,baseline.receipt.duration)
    const {original,candidate,evidence}=input
    let releaseInfo=null
    if(selection==='third'){
      const proof=await readFile(join(home,'farewell/native-5f2a7l4g',i+'.comparison.json'))
      assert.equal(await sha(proof),release[i])
      const r=JSON.parse(proof)
      assert.deepEqual(r.proposal,evidence.report.receipt)
      assert.equal(r.target,seal.plan)
      assert.equal(r.original,seal.original)
      assert.deepEqual(r.nearAfter,[])
      releaseInfo={approach:r.nearBefore,between:r.newNearBetween,prev:r.frames.map(f=>f.prior.skinMm)}
    }
    const skin=distances(split[i+'-adjusted.json.gz'],evidence.report)
    result.push({label,selection,seal,baseline,evidence,releaseInfo,skin,original:original.toString('base64'),candidate:candidate.toString('base64'),
      front:clips.front.toString('base64'),reverse:clips.reverse.toString('base64')})
  }
  return result
}
