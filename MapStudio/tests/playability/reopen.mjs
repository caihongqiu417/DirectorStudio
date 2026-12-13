/** Recompute both SDK and UI reports from the saved portable worlds.
 * No DOM, media decoder, game engine or live service required. */
import assert from 'node:assert/strict'
import {readFile,readdir} from 'node:fs/promises'
import {join} from 'node:path'
import {unzipSync,strFromU8} from 'fflate'
import {compile,Session} from '../../sdk/index.ts'
import {evaluatePlaySpace} from '../../sdk/playability/index.ts'

const dir=process.env.PLAY_REVIEW
if(!dir)throw Error('请指定 PLAY_REVIEW。')
const read=async file=>JSON.parse(await readFile(join(dir,file),'utf8'))
async function verify(file,rules,expected){
  const bytes=await readFile(join(dir,file))
  const data=unzipSync(bytes,{filter:entry=>entry.name==='world.json'})
  const session=new Session(JSON.parse(strFromU8(data['world.json'])))
  const report=evaluatePlaySpace(compile(session.world),rules)
  // Undefined optional properties and negative zero normalize at the JSON boundary.
  assert.deepEqual(JSON.parse(JSON.stringify(report)),expected,file)
  return file
}
const {cases}=await read('matrix/summary.json')
for(const {name} of cases){
  const p='matrix/'+name+'/'
  await verify(p+name+'.zaojing',await read(p+'rules.json'),(await read(p+'result.json')).report)
}
const reviews=(await readdir(dir)).filter(n=>/^review-[A-Za-z0-9_-]+$/.test(n))
const folder=process.argv[2]??reviews[0]
assert.ok(reviews.includes(folder)&&(process.argv[2]||reviews.length===1),'请传入唯一的 review- 目录名。')
const saved=['blocked','approved','reopened','existing','existing-repaired']
for(const name of saved){
  const p=folder+'/'+name,{rules,report}=await read(p+'.json')
  await verify(p+'.zaojing',rules,report)
}
console.log('重开后报告逐项相同',cases.length,'份测试工程与',saved.length,'份工作台工程')
