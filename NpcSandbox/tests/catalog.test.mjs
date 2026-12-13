import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {skillCatalog,mergeSkillCatalog} from '../sdk/catalog.mjs'
import {compile,revise,validate,Stage} from '../sdk/index.mjs'

const base={id:'nova',name:'星光',color:'#abc012',release:.8,recovery:.9}
const catalog=(options={})=>skillCatalog({format:'skillstudio/project@1',skills:[{...base,...options}]})
const seconds=options=>catalog(options).skillSeconds.nova
const burst={action:'cast',count:3,interval:.175}
const animation={start:1,end:5,speed:2}

test('旧目录、抬手连发、聚气连发与不追加连发时长的其他动作',async()=>{
  assert.equal(seconds(),.8+.9)
  for(const action of ['cast','gather','leap','sweep']){
    const spec=catalog({...burst,action})
    const beat={actor:'a',target:'b',action:'skill',skill:'nova',text:''}
    const take=await compile(spec,[beat],{synthesize:async()=>[Buffer.alloc(0)]})
    assert.equal(take.frames,['cast','gather'].includes(action)?62:51)
  }
  assert.equal(seconds({...burst,interval:0}),.8+.9)
  assert.equal(seconds({...burst,animation}),2)
  assert.equal(seconds({...burst,animation:{start:1,end:2,speed:3}}),.8)
  assert.equal(seconds({...burst,animation:{start:1,end:2,speed:.25}}),4)
  assert.deepEqual(catalog({animation}).library,[base])
})

test('接受恰好 15 秒，拒绝更长的连发或导入动作及坏数据',()=>{
  assert.equal(seconds({animation:{start:0,end:30,speed:2}}),15)
  assert.equal(seconds({...burst,release:1,recovery:1,count:14,interval:1}),15)
  assert.throws(()=>seconds({...burst,count:32,interval:1}),/nova.*15 秒/)
  assert.throws(()=>seconds({animation:{start:0,end:30.001,speed:2}}),/nova.*15 秒/)
  for(const change of [{speed:0},{speed:4},{start:-1},{end:1},{end:NaN},{speed:'2'}])
    assert.throws(()=>seconds({animation:{...animation,...change}}),/动作裁切/)
  for(const change of [{count:0},{count:3.5},{count:33},{interval:-1},{interval:Infinity}])
    assert.throws(()=>seconds({...burst,...change}),/连发/)
})

test('合并按稳定 ID 去重，保留既有技能，拒绝超量',()=>{
  const first=catalog()
  const merged=mergeSkillCatalog(first,catalog({name:'新名',animation}))
  assert.deepEqual(merged.skills,['nova'])
  assert.equal(merged.library.length,1)
  assert.equal(merged.library[0].name,'新名')
  assert.equal(merged.skillSeconds.nova,2)
  const more=mergeSkillCatalog(merged,catalog({id:'__proto__'}))
  assert.equal(more.skillSeconds.__proto__,.8+.9)
  assert.equal(more.skillSeconds.nova,2)
  assert.throws(()=>mergeSkillCatalog({skills:Array.from({length:32},(_,i)=>String(i))},first),/32/)
})

test('月桥第 4 镜换招，指定动作、六段原声和后续帧位在重开后仍一致',async()=>{
  const take=JSON.parse(await readFile(new URL('../examples/moonlight.take.json',import.meta.url)))
  const spec=mergeSkillCatalog(take,catalog({...burst,animation}))
  const beat={...take.cues[3],skill:'nova'}
  const edited=await revise({take:{...take,...spec},index:3,beat},{})
  const result=validate(JSON.parse(JSON.stringify(edited)))
  assert.deepEqual(result,edited)
  assert.equal(result.cues[3].text,'潮汐之脉！')
  assert.equal(result.cues[3].frames,60)
  assert.deepEqual(result.cues.map(c=>c.frame),[0,73,165,235,295,369])
  assert.equal(result.frames,449)
  assert.deepEqual(result.cues.map(c=>c.pcm),take.cues.map(c=>c.pcm))
  assert.equal(take.pins[1].action,'tide-pulse')
  assert.deepEqual(result.pins,[take.pins[0],{shot:4,actor:'a',action:'nova'},take.pins[2]])
  const log=[]
  const stage=new Stage({start(){},stop(){},cue:(c,k)=>log.push([c.skill||c.action,k])})
  await stage.replace(()=>result)
  for(const frame of [235,294,295])stage.tick(frame/30)
  assert.deepEqual(log,[['nova',0],['guard',0]])
})

test('同一编号导入更长动作时，不能让未重拍的镜头短于新动作',async()=>{
  const beat={actor:'a',target:'b',action:'skill',skill:'nova',text:''}
  const original=await compile(catalog(),[beat,beat],{synthesize:async()=>[Buffer.alloc(0),Buffer.alloc(0)]})
  assert.equal((await revise({take:original,index:0,beat},{})).frames,102)
  const take={...original,...mergeSkillCatalog(original,catalog({animation}))}
  await assert.rejects(revise({take,index:0,beat},{}),/第 2 镜短于技能 nova/)
  const legacy={...original,skillSeconds:undefined}
  assert.equal((await revise({take:legacy,index:0,beat},{})).cues[1].frames,51)
})
