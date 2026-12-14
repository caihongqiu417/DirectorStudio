import {readFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {dirname,join,basename} from 'node:path'
import {mannequin,block} from '../../project/terrain/geometry.mjs'
import {signature} from '../portguard/index.mjs'
import assert from 'node:assert/strict'

const filename=process.argv[2]
if(!filename?.endsWith('.take.json'))throw Error('需要可编辑试拍工程')
const read=async tail=>JSON.parse(await readFile(filename.slice(0,-10)+tail+'.json'))
const take=await read('.take'),raw=await read(''),steps=await read('.steps')
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
assert.equal(sha(await readFile(filename)),raw.source)
assert.equal(raw.source,await signature(take))
const report=JSON.parse(await readFile(join(dirname(filename),'report.json')))
const record=report.records.find(r=>r.name===basename(filename,'.take.json'))
assert.equal(record.token,raw.source)
assert.equal(record.proof,await signature(raw))
assert.equal(record.steps,await signature(steps))
const {fps,id,frames}=raw,hz=take.systems.rigid.hz
assert.equal(steps.length,frames.length*hz/fps)
const feet=Object.fromEntries(take.systems.rigid.proxies.filter(p=>p.actor===id&&p.joint.endsWith('Foot')&&
  p.shapes?.length>1).map(p=>[p.joint,p.shapes]))
const joints=frames.map(f=>f.joints)
const rig=mannequin(joints,fps,feet)
const crate=block('Box',frames[0].box.size,[.5,.5,.5])
const b64=bytes=>Buffer.from(bytes).toString('base64')
process.stdout.write(JSON.stringify({source:raw.source,proof:await signature(raw),fps,hz,
  actor:b64(rig.bytes),box:b64(crate),frames:joints.map(joints=>({joints})),
  steps:steps.filter(s=>s.time>=0).map(s=>[s.time,s.box.position,s.box.rotation])}))
