// CLI fixture. The SDK and the editor know nothing about this staging.
import {createHash} from 'node:crypto'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import assert from 'node:assert/strict'
import {createTake,createSession} from '../../index.mjs'
import {edited} from './edit.mjs'
const [out,inputs,wharf,bench]=process.argv.slice(2)
if(!bench)throw Error('node core/studio/ensemble.mjs <new output> <director-clip folder> <dock.take.json> <bench.take.json>')
await mkdir(resolve(out))
const read=async path=>JSON.parse(await readFile(path,'utf8'))
const save=(name,x)=>writeFile(join(out,name+'.json'),JSON.stringify(x),{flag:'wx'})
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex')
const summary={}
function measure(take,key){
  const t=createTake(take)
  const digests=[],events=[],held=[],gate=[],cloth=[],redirect=[],water=[]
  const time=performance.now()
  try{
    for(let i=0;i<t.length;i++){
      const f=t.at(i)
      digests.push(hash(f))
      for(const e of f.events)if(e.type.startsWith('scene.')||e.type.startsWith('grasp.')||e.type==='rigid.contact')events.push(e)
      for(const g of f.channels.grasp?.owners??[])held.push([i,g.actorId])
      for(const j of f.channels.rigid?.joints??[])gate.push(j.value)
      if(f.channels.cloth?.items.some(x=>x.metrics.hits.length))cloth.push(i)
      if(f.channels.environment?.contacts.some(x=>x.actor&&x.kind==='water'))water.push(i)
      if(f.channels.rigid?.contacts.some(x=>[x.a,x.b].some(id=>take.dynamicIds?.includes(id))&&
        [x.a,x.b].some(id=>f.channels.rigid.proxies.some(p=>p.id===id))))redirect.push(i)
    }
    const ms=performance.now()-time
    const scrubs=[0,.9,.1,.8,.5,.4,.95,1].map(x=>Math.round(x*(t.length-1)))
    for(const tick of scrubs)assert.equal(hash(t.at(tick)),digests[tick])
    const report={frames:t.length,fps:t.fps,source:hash(take),digest:hash(digests),scrubs,ms,events,held,
      maxRotationDeg:Math.max(0,...gate.map(Math.abs))*180/Math.PI,cloth,water,redirect}
    console.log(key,ms.toFixed(0),report.maxRotationDeg.toFixed(2),cloth.length,water.length,
      events.filter(e=>e.type!=='rigid.contact').map(e=>[e.tick,e.type]))
    return summary[key]=report
  }finally{t.dispose()}
}
async function compare(name,source,action){
  const session=createSession(source)
  async function run(label,take){
    const path=name+'.'+label
    await save(path+'.take',take)
    const restored=await read(join(out,path+'.take.json'))
    assert.equal(hash(restored),hash(take))
    return measure(restored,path)
  }
  const original=await run('original',session.project)
  const preview=session.propose(edited(session.project,action))
  const moved=await run('moved',preview.project)
  assert.equal(hash(session.project),original.source)
  session.approve(preview.id)
  const back=session.undo()
  const undo=await run('undo',back.project)
  session.approve(back.id)
  assert.equal(undo.digest,original.digest)
  assert.equal(hash(session.project),original.source)
  assert.notEqual(original.digest,moved.digest)
  return {original,moved}
}
for(let i=0;i<2;i++){
  const project=await read(join(inputs,i+'.take.json'))
  const cue=project.systems.scene.scene.interactions.find(c=>c.kind==='handoff')
  const initial=project.frames[0].bodies.find(b=>b.id===cue.body)
  // Physical stage dimensions from Assets/Art/CoastalScenery.cs. Mass uses
  // the inactive property default in these files, not a measured article.
  const floor={id:'studio-floor',mode:'fixed',position:[0,-.13,0],shape:{type:'box',size:[62,.26,62]},ground:true}
  project.systems.rigid={releaseBody:cue.body,hz:240,bodies:[floor,
    {id:cue.body,mode:'dynamic',mass:1,shapes:initial.shapes,friction:.58,restitution:.08}]}
  project.metadata.description='导演片场 · 手部按采样点展示。试着把接收者沿 Z 移动 20 厘米。松手后按 1 千克盒形代理计算，撞地冲量可能早于可见接触。'
  project.metadata.labels[cue.receiver.actor]='接收者'
  project.metadata.labels[cue.giver.actor]='递出者'
  const {original,moved}=await compare(i,project,{action:'actor',id:cue.receiver.actor,value:[0,0,.2]})
  assert(original.events.some(e=>e.type==='grasp.transfer'&&e.tick===cue.tick))
  assert(!original.events.some(e=>e.type==='scene.detached'))
  const detach=moved.events.find(e=>e.type==='scene.detached')
  assert(!moved.events.some(e=>e.type==='grasp.transfer'))
  assert(moved.events.some(e=>e.type==='grasp.miss'))
  assert(moved.events.some(e=>e.type==='scene.landed'&&e.tick>detach.tick))
}
const dock=await read(wharf)
dock.title='造境 · 浅滩通行'
dock.metadata.description='造境 · 船坞局部平底水域。试着选“走位 · 演员”，沿 Z 移动 75 厘米，比较挡板、挂布和箱子。'
const {original,moved}=await compare('dock',dock,{action:'actor',id:dock.frames[0].actors[0].id,value:[0,0,.75]})
assert(original.maxRotationDeg>45&&moved.maxRotationDeg<1)
assert(original.cloth.length>0&&moved.cloth.length===0)
assert(moved.redirect.length>0)
const reference=await read(bench)
reference.title='动捕 · 落座与触帘'
reference.metadata.labels.lead='演员'
reference.metadata.description='空白镜头 · 把演员沿 X 移动 100 厘米，试拍一次单独走位，再试一次带座具走位。'
await save('bench.original.take',reference)
const performer=reference.frames[0].actors[0].id
for(const action of ['actor','linked']){
  const shifted=edited(reference,{action,id:performer,value:[1,0,0]})
  const t=createTake(shifted)
  let count=0
  try{
    for(let tick=0;tick<t.length;tick++){
      const f=t.at(tick)
      if(f.channels.actors.some(a=>a.contacts.some(c=>c.kind==='seat'&&c.touching)))count++
    }
  }finally{t.dispose()}
  assert.equal(count,action==='actor'?0:240)
  await save('bench.'+action+'.take',shifted)
  console.log(action,count)
}
await save('results',summary)
console.log('Read-back checks passed')
