import {readFile,writeFile,mkdtemp} from 'node:fs/promises'
import {join} from 'node:path'
import {homedir} from 'node:os'
import assert from 'node:assert/strict'
import {readPack,sha} from '../pack.mjs'
import {angleCopy,previewAngle,undoAngle} from './rotation.mjs'

const root=join(homedir(),'Documents/ZaojingReview/CinePhysics-1213/core/project')
const area=join(root,'handle')
const [first,rank='0',second=first,rankB=rank]=process.argv.slice(2)
const records={}
const folder=await mkdtemp(join(area,'copy-'))
console.log(folder)
for(const [id,name,index] of [['0',first,rank],['1',second,rankB]]){
  if(process.env.HANDLE_ONLY&&process.env.HANDLE_ONLY!==id)continue
  assert(/^(expand|route)-[\w-]+$/.test(name)&&/^\d+$/.test(index))
  const path=join(area,name)
  const parse=async f=>JSON.parse(await readFile(join(path,f),'utf8'))
  const run=await parse('run.json')
  const entries=(await parse('scores.json'))[id]
  const screen=name.startsWith('route-')?await parse('clearance.json'):null
  assert(/^\d+$/.test(id))
  const raw=entries.raw
  const tests=Object.entries(entries).filter(([key,r])=>key!=='raw'&&r.maxBend<raw.maxBend&&
     r.maxRelative<raw.maxRelative&&r.maxWorld<=raw.maxWorld&&r.maxElbow<raw.maxElbow&&r.finalMm<.001&&r.finalDeg<.001&&
     (screen?Math.min(screen[id][key].incoming,screen[id][key].outgoing)>3&&r.otherBend<80&&r.otherTurn<45:
     r.otherBend<=raw.otherBend&&r.otherTurn<=raw.otherTurn))
  assert(tests[Number(index)],'此作品没有符合当前动作及间隙门槛的候选')
  const [tag,score]=tests[Number(index)]
  const lines=await readFile(join(path,id+'.balance.jsonl'),'utf8')
  const solved=lines.trim().split(/\r?\n/).map(s=>JSON.parse(s)).find(s=>s.tag===tag)
  const original=await readFile(join(root,'landing/player-IRtCEI',id+'-landing.directorpack'))
  const {doc,signature:source}=await readPack(original)
  assert.equal(source,run.sources[id].source)
  assert.equal(run.sources[id].states,await sha(await readFile(join(path,id+'.steps.jsonl'))))
  assert.equal(run.sources[id].plan,await sha(await readFile(join(path,id+'.plan.json'))))
  const cue=doc.handoffs[0]
  const edit={cueId:cue.id,propId:cue.prop,rotation:solved.rotation}
  const tested=(await parse(id+'.plan.json')).trials.find(row=>row.tag===tag)
  if(tested.keys.length)edit.poses=tested.keys
  if(tested.other?.length)edit.receiver=tested.other
  const bytes=await angleCopy(original,{source,edit})
  const reopened=await readPack(bytes)
  const copy=reopened.signature
  const expected=previewAngle(doc,edit)
  assert.deepEqual(reopened.doc,expected)
  assert.deepEqual(Buffer.from(await undoAngle(bytes,original,{source,copy})),original)
  records[id]={name,source,copy,tag,edit,score,raw,shaBalance:await sha(new TextEncoder().encode(lines))}
  await writeFile(join(folder,id+'.directorpack'),bytes,{flag:'wx'})
  console.log(id,tag,score.bend,edit.rotation)
}
await writeFile(join(folder,'report.json'),JSON.stringify(records),{flag:'wx'})
