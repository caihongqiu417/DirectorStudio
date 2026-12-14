// Run serially against the original captured clips and both exported editions.
import assert from 'node:assert/strict'
import {mkdir,mkdtemp,readFile,writeFile} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import {createSession} from '../../take.mjs'
import {choose,choices} from '../model.mjs'
import {renderStage} from '../landing/runtime.mjs'
import {fromPackage,savePackage} from '../browser.mjs'
import {readPack} from '../pack.mjs'
import {changeArchive,digest,mode,strictOpen,verifyExport} from './probe.mjs'
import R from '@dimforge/rapier3d-compat'

const [input,output]=process.argv.slice(2)
if(!input||!output)throw Error('请给出实测 project 根目录和独立报告目录')
const root=resolve(input)
await mkdir(output,{recursive:true})
const dir=await mkdtemp(join(resolve(output),'test-'))
const log={time:new Date().toISOString(),node:process.version,fixtures:[],checks:[]}
const read=(...names)=>readFile(join(root,...names))
const tests=[],library=[]
await R.init()
for(const i of [0,1]){
  const raw=await read('intervals-DWUOFM',i+'.original.take.json')
  const template=JSON.parse(raw)
  assert.ok(!template.native.active&&!template.native.landingReviews)
  library.push(template)
  const original=Buffer.from(template.native.archive,'base64')
  const box=await read('review09',i+'-avoid.directorpack')
  const exact=await read('landing','trial-yMRLLp',i+'-exact480.directorpack')
  const source=choose(template,choices(template).at(-1))
  const hull=choose(source,{action:'landing',id:source.native.id})
  const cache=await renderStage(hull,R)
  const pack=await readPack(exact)
  const hashes={original:digest(original),box:digest(box),exact:digest(exact),template:digest(raw)}
  log.fixtures.push({i,hashes,id:hull.native.id,release:hull.native.active.start,first:cache.landing.first,
    lowest:cache.landing.lowest,receipt:cache.nativeReceipt})
  tests.push({template,original,box,exact,source,hull,cache,pack,hashes})
}
const sealedEdit=async (input,edit)=>{
  const result=await changeArchive(input,edit)
  await readPack(result)
  assert.notEqual(digest(result),digest(input))
  return result
}
for(const [i,t] of tests.entries()){
  const {template,original,box,exact,source,hull,cache,pack,hashes}=t
  const other=tests[1-i]
  const id=hull.native.id
  const start=hull.native.active.start
  const prop=doc=>doc.props.find(p=>p.id===id)
  const check=async(label,fn)=>{
    const row={i,label}
    log.checks.push(row)
    try{
      const detail=await fn()
      if(detail!==undefined)row.detail=detail
      row.ok=true
    }catch(e){
      row.ok=false
      row.reason=String(e.message).slice(0,400)
      console.error(i,label,row.reason)
    }
  }
  const refuse=async(label,fn,expected)=>check(label,async()=>{
    let reason
    try{await fn()}catch(e){
      if(e.constructor!==Error)throw e
      reason=e.message
    }
    assert.ok(reason,'误接收')
    if(expected)assert.match(reason,expected)
    return {refused:reason}
  })
  const open=(bytes,opts={})=>strictOpen(R,bytes,[other.template,template],{name:(1-i)+'-错名.directorpack',...opts})
  await check('原作、旧档、外形档资源相同，只有释放后的自由运动键不同',async()=>{
    const base=await readPack(original)
    const legacy=await readPack(box)
    assert.equal(base.signature,template.native.signature)
    assert.equal(legacy.signature,digest(await read('landing','trial-yMRLLp',i+'-box.directorpack')))
    const resources=p=>new Map([...p.hashes].filter(([key])=>key!=='project.director'))
    assert.deepEqual(resources(pack),resources(base))
    assert.deepEqual(resources(legacy),resources(base))
    const doc=structuredClone(pack.doc)
    const keys=prop(doc).motion
    const prev=prop(legacy.doc).motion
    const {position,rotation,scale}=prop(base.doc)
    assert.equal(start,36)
    assert.equal(doc.duration,52)
    assert.deepEqual(keys[0],{frame:start-1,position,rotation,scale,curve:'Hold'})
    assert.deepEqual(prev[0],keys[0])
    assert.equal(keys.length,doc.duration-start+1)
    assert.equal(prev.length,keys.length)
    const changed=[]
    for(const [k,key] of keys.entries()){
      if(!k)continue
      assert.equal(key.frame,k+start-1)
      assert.equal(key.curve,'Linear')
      assert.notDeepEqual(key,prev[k])
      changed.push(key.frame)
    }
    prop(doc).motion=prev
    assert.deepEqual(doc,legacy.doc)
    return {protected:start-1,changed,resources:resources(base).size}
  })
  for(const [bytes,opts,modes] of [
    [original,{},['original']],[box,{},['box']],[exact,{},['box','convex@1']],[exact,{landing:true},['convex@1']]
  ]){
    await check('反序库错名重开并逐字节导出 '+modes.join(' → '),async()=>{
      const opened=await open(bytes,opts)
      assert.equal(opened.source.native.signature,hashes.original)
      assert.deepEqual(opened.trace.map(t=>t.mode),modes)
      await verifyExport(opened,bytes)
      return {trace:opened.trace,digest:digest(bytes)}
    })
  }
  const boxCache=await renderStage(source,R)
  await check('从原作选试拍，预览、放弃、确认、撤销两次和重做两次',async()=>{
    const session=createSession(template)
    const stages=[]
    async function compare(bytes){
      const project=session.project
      const fresh=await renderStage(project,R)
      await verifyExport({source:project,cache:fresh},bytes)
      stages.push(mode(project))
    }
    session.approve(session.propose(source).id)
    const draft=session.propose(hull)
    await compare(box)
    session.discard(draft.id)
    assert.throws(()=>session.approve(draft.id),/Expired preview/)
    await compare(box)
    session.approve(session.propose(hull).id)
    await compare(exact)
    for(const bytes of [box,original]){
      session.approve(session.undo().id)
      await compare(bytes)
    }
    for(const bytes of [box,exact]){
      session.approve(session.redo().id)
      await compare(bytes)
    }
    return stages
  })
  await check('手动换回盒形再切回外形，松手前及原证据不变',async()=>{
    assert.equal(mode(hull),'convex@1')
    assert.equal(hull.systems.rigid.hz,480)
    assert.equal(source.systems.rigid.hz,240)
    assert.ok(source.native.review&&!hull.native.review)
    assert.ok(!hull.frames.slice(start).some(f=>f.channels?.surfaces))
    assert.deepEqual(hull.frames.slice(0,start),source.frames.slice(0,start))
    assert.deepEqual(cache.frames.slice(0,start).map(f=>f.meshPoses),boxCache.frames.slice(0,start).map(f=>f.meshPoses))
    const back=choose(hull,choices(template).at(-1))
    await verifyExport({source:back,cache:await renderStage(back,R)},box)
    const again=choose(back,{id,action:'landing'})
    await verifyExport({source:again,cache:await renderStage(again,R)},exact)
  })
  const alt=choose(choose(template,choices(template)[0]),{id,action:'landing'})
  assert.equal(alt.native.active.start,start)
  assert.notDeepEqual(alt.native.active,hull.native.active)
  const altCache=await renderStage(alt,R)
  await check('同作品同帧不同试拍用自己缓存可导出重开',async()=>{
    const bytes=await savePackage(alt,altCache)
    assert.notEqual(digest(bytes),hashes.exact)
    const opened=await open(bytes)
    assert.deepEqual(opened.source.native.active,alt.native.active)
    await verifyExport(opened,bytes)
    return digest(bytes)
  })
  await refuse('不允许旧档轨迹冒充外形档',()=>open(box,{landing:true}),/另行修改/)
  await refuse('禁用重试时不允许外形档冒充旧档',()=>open(exact,{retry:false}),/另行修改/)
  await refuse('只给另一件作品的镜头库',()=>strictOpen(R,exact,[other.template]),/采样/)
  const fake={...template,native:{...template.native,signature:hashes.exact}}
  await refuse('伪造原档摘要命中快捷返回',()=>fromPackage(exact,'原作.directorpack',[fake]),/原作附件/)
  const swapped={...template,native:{...template.native,archive:other.template.native.archive}}
  for(const [bytes,label] of [[original,'原作'],[exact,'副本']])
    await refuse(label+'模板的原始附件调包',()=>fromPackage(bytes,'作品.directorpack',[swapped]),/原作附件/)
  const badReview=structuredClone(source)
  badReview.native.review.copy=other.hashes.box
  await refuse('旧轨的帧间报告错用另一件作品的摘要',()=>renderStage(badReview,R))
  const mixed=/试拍缓存|落地缓存|落地预览/
  await refuse('直接导出，跨作品同档缓存',()=>savePackage(hull,other.cache),mixed)
  await refuse('直接导出，旧缓存写外形档',()=>savePackage(hull,boxCache),mixed)
  await refuse('直接导出，外形缓存写旧档',()=>savePackage(source,cache),mixed)
  await refuse('直接导出，同作品同帧不同试拍',()=>savePackage(hull,altCache),mixed)
  await refuse('直接导出，同作品同帧不同试拍反向互换',()=>savePackage(alt,cache),mixed)
  const noReceipt=structuredClone(cache)
  delete noReceipt.nativeReceipt
  await refuse('直接导出，无整轨摘要',()=>savePackage(hull,noReceipt),mixed)
  for(const index of [start,48,cache.frames.length-1]){
    const changed=structuredClone(cache)
    changed.frames[index].meshPoses.find(p=>p.id===id).position[1]+=.001
    await refuse('直接导出，缓存 F'+index+' 向上改 1 毫米',()=>savePackage(hull,changed),mixed)
  }
  for(const [label,edit] of [
    ['频率',p=>p.systems.rigid.hz=240],
    ['时刻',p=>p.systems.rigid.firstFree++],
    ['版本',p=>p.native.active.landing='convex@2']
  ]){
    const changed=structuredClone(hull)
    edit(changed)
    await refuse('外形档误设'+label,()=>renderStage(changed,R),/外形落地/)
  }
  const unsealed=await changeArchive(exact,doc=>prop(doc).motion.at(-1).position.x+=.001,{seal:false})
  await refuse('未更新清单就改末帧',()=>readPack(unsealed),/清单/)
  for(const [label,edit] of [
    ['保护键插值更换',doc=>prop(doc).motion[0].curve='Linear'],
    ['保护键删除',doc=>prop(doc).motion.shift()],
    ['跨作品互换整轨',doc=>prop(doc).motion=structuredClone(other.pack.doc.props[0].motion)],
    ['演员原始位置更换',doc=>doc.actors[0].position.z+=.001],
    ...[start,48,cache.frames.length-1].map(tick=>['F'+tick+' 向上改 1 毫米',
      doc=>prop(doc).motion.find(key=>key.frame===tick).position.y+=.001])
  ]){
    const changed=await sealedEdit(exact,edit)
    await refuse('重做清单，'+label,()=>open(changed),/另行修改|采样/)
  }
  await check('原输入磁盘摘要未变',async()=>{
    assert.equal(digest(await read('intervals-DWUOFM',i+'.original.take.json')),hashes.template)
    assert.equal(digest(await read('review09',i+'-avoid.directorpack')),hashes.box)
    assert.equal(digest(await read('landing','trial-yMRLLp',i+'-exact480.directorpack')),hashes.exact)
  })
}
log.total=log.checks.length
log.failed=log.checks.filter(r=>!r.ok).length
log.refused=log.checks.filter(r=>r.detail?.refused).length
await writeFile(join(dir,'report.json'),JSON.stringify(log,null,2)+'\n',{flag:'wx'})
console.log({dir,total:log.total,failed:log.failed,refused:log.refused})
if(log.failed)process.exitCode=1
