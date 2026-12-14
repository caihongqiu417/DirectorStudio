import {readFile,writeFile,mkdir,mkdtemp} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import {createTake} from '../../../index.mjs'
import {forViewport} from '../../studio/bake.mjs'
import {bytesOf,sha} from '../pack.mjs'
import {check} from './geometry.mjs'
import {exportScene} from './scene.mjs'

const home=resolve(process.argv[2])
const dir=join(home,'grade/portui/run-BkltDR')
const guardMode=process.argv[3]==='--guard'
const guard=guardMode?await (await import('../../grade/pushcapture/index.mjs')).loadGuardPair(home):null
const editor=guardMode?null:JSON.parse(await readFile(join(dir,'results.json')))
check(guard||editor?.passed,'需要编辑器确认记录')
const folder=join(home,'project/terrain')
await mkdir(folder,{recursive:true})
const out=await mkdtemp(join(folder,'build-'))
console.log(out)
const rows=[]
for(const label of guardMode?['4-before','4-after']:process.argv.slice(3)){
  check(/^[0-9]+-(before|after)$/.test(label),'未知版本')
  const [n,v]=label.split('-')
  const proof=editor?.tests[n]
  const file=guard?guard[v].file:'grade/portui/run-BkltDR/'+label+'.take.json'
  const bytes=await readFile(join(home,file))
  const take=JSON.parse(bytes)
  const digest=await sha(bytes)
  check(guard?guard[v].digest===digest:proof.passed&&proof.exports[v].sha===digest&&proof.exports[v].expected===digest&&
    proof.exports[v==='before'?'undo':'reopen'].sha===digest,'重开或撤销后内容不符')
  const {geometry,extras}=take.metadata.port
  const pair=guard?[guard.before.take,guard.after.take]:await Promise.all(['before','after'].map(async version=>{
    const content=await readFile(join(dir,n+'-'+version+'.take.json'))
    check(await sha(content)===proof.exports[version].sha,'对照版本发生改变')
    return JSON.parse(content)
  }))
  const [base,edited]=pair
  check(pair.every(p=>p.metadata.port.extras.actor===extras.actor&&p.frames.length===take.frames.length&&p.fps===take.fps),'演员或时基不一致')
  // Keep the same shoe mesh for both views when the edit adds a physical sole.
  const shoeProxies=edited.systems.rigid.proxies
  const centre=base.frames[Math.floor(base.frames.length/2)].actors.find(a=>a.id===extras.actor).joints.Pelvis
  const props=[...geometry.map(p=>p.id),...extras.trial.filter(id=>take.systems.scene.scene.bodies.some(b=>b.id===id))]
  const {plan,archive,panels}=await exportScene(take,{actor:extras.actor,props,labels:take.metadata.labels,
    centre,shoeProxies,version:v==='before'?'原版':'确认版',
    colors:{[extras.crate]:[.84,.42,.09],[extras.gate]:[.22,.48,.41]}},t=>createTake(forViewport(t)))
  const data=Buffer.concat(panels.map(p=>Buffer.from(new Float32Array(p.frames.flat()).buffer)))
  const input=bytesOf(plan)
  for(const [ext,b] of [['.plan.json',input],['.surface.bin',data],['.directorpack',archive]]){
    await writeFile(join(out,label+ext),b,{flag:'wx'})
  }
  const entry={label,file,digest,shoes:guard?guard.after.digest:proof.exports.after.sha,plan:await sha(input),surface:await sha(data),pack:await sha(archive)}
  console.log(label,plan.duration,plan.panels.length,archive.length,data.length)
  rows.push(entry)
}
check(rows.length>0,'缺少试拍版本')
await writeFile(join(out,'report.json'),JSON.stringify(rows,null,2),{flag:'wx'})
