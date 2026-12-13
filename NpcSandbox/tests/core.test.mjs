import {test} from 'node:test'
import assert from 'node:assert/strict'
import {skillCatalog} from '../sdk/catalog.mjs'
import {compile,prepare,revise,extend,Stage,validate,historyAt} from '../sdk/index.mjs'
const project={story:'相遇',skills:['nova'],skillSeconds:{nova:2.3}}
const skill={actor:'b',target:'a',action:'skill',text:'停！',skill:'nova'}
const line={actor:'a',target:'b',action:'speak',text:'我来了。'}
const providers={synthesize:async lines=>lines.map(l=>Buffer.alloc(l.text.length*4800,7))}
test('单人独白会在配音前重排，保留已指定的角色和动作',async()=>{
  let calls=0
  const take=await prepare({...project,pins:[{shot:3,actor:'a',action:'nova'}]},{
    ...providers,generate:async({schema})=>{
      calls++
      const value=Object.fromEntries(Object.entries(schema.properties).map(([key,o])=>[key,{
        actor:o.properties.actor.enum[0],action:o.properties.action.enum[0],text:key
      }]))
      return {value}
    }})
  assert.equal(calls,2)
  assert.equal(take.cues[1].actor,'b')
  assert.equal(take.cues[2].skill,'nova')
})
test('技能工程只导入可移植数据，坏时长和保留名要拒绝',async()=>{
  const doc={format:'skillstudio/project@1',skills:[{id:'nova',name:'星',color:'#abcdef',release:.8,recovery:.9,ignored:true}]}
  const catalog=skillCatalog(doc)
  assert.equal(catalog.library[0].ignored,undefined)
  assert.equal((await compile(catalog,[skill],providers)).frames,51)
  doc.skills[0].id='guard'
  assert.throws(()=>skillCatalog(doc))
  doc.skills[0].id='nova'
  doc.skills[0].release=-1
  assert.throws(()=>skillCatalog(doc))
})
test('续演只向后排新镜头，历史采用先前对白，纠正的画面观察优先',async()=>{
  const take=await prepare({...project,beats:[line,skill]},providers)
  let calls=0
  const next=await extend({take,story:'雨停了',reference:'石桥'},{
    ...providers,generate:async({messages})=>{
      calls++
      assert.match(messages[1].content,/石桥/)
      assert.match(messages[1].content,/我来了/)
      return {value:Object.fromEntries(Array.from({length:6},(_,i)=>['shot'+(i+1),{actor:i%2?'a':'b',action:'speak',text:'知道了'}]))}
    }})
  assert.equal(calls,1)
  assert.equal(next.cues.length,8)
  assert.deepEqual(next.cues.slice(0,2),take.cues)
  assert.equal(next.cues[2].frame,take.frames)
})
test('拒绝格式损坏或只有半个采样的声音',async()=>{
  const take=await compile(project,[line],providers)
  for(const pcm of ['AQ==','!bad','QQ=','AAA!']){
    take.cues[0].pcm=pcm
    assert.throws(()=>validate(take))
  }
})
test('技能时长在帧边界只消除浮点尾差，真实余量向上取整',async()=>{
  const frames=async nova=>(await compile({...project,skillSeconds:{nova}},[skill],providers)).frames
  assert.equal(await frames(.8+.9),51)
  assert.equal(await frames(1.7000001),52)
  assert.equal(await frames(1.6999999),51)
})
test('直接编译技能表后交给 Stage，宿主时长与编号不丢失',async()=>{
  const take=validate(await compile(project,[skill],providers))
  assert.equal(take.frames,69)
  assert.deepEqual(take.skills,['nova'])
  assert.deepEqual(take.skillSeconds,project.skillSeconds)
  const log=[]
  const stage=new Stage({start(){},stop(){},cue:(c,k)=>log.push([c.skill,k]),finish:()=>log.push('end')})
  await stage.replace(()=>take)
  stage.tick(.1);stage.tick(.1);stage.tick(2.3)
  assert.deepEqual(log,[['nova',3],'end'])
})
test('不执行未知技能、重复人物编号和重叠动作',async()=>{
  await assert.rejects(compile({},[skill],providers))
  await assert.rejects(compile({cast:[{id:'a',name:'甲'},{id:'a',name:'乙'}]},[line],providers))
  const take=await compile(project,[skill,line],providers)
  take.cues[1].frame=11
  assert.throws(()=>validate(take))
})
test('打断、跳过过期技能、拒收过期返回，且历史中不提前泄漏台词',async()=>{
  const take=await compile(project,[skill,line],providers)
  const events=[]
  const stage=new Stage({start(){},stop:()=>events.push('stop'),cue:c=>events.push(c.action)})
  let done
  const pending=stage.replace(()=>new Promise(resolve=>{done=resolve}))
  await stage.replace(()=>take)
  done(take)
  assert.equal(await pending,false)
  stage.tick(2.4)
  assert.ok(!historyAt(take,stage.frame).includes(line.text))
  stage.interrupt()
  assert.deepEqual(events,['speak','stop'])
})
test('局部改词只合成改动的一句、保留其余 PCM，机位调整无需合成',async()=>{
  const take=await prepare({...project,beats:[line,skill,line]},providers)
  const beat={...skill,text:'原地等待，谁也不许靠近。'.repeat(4)}
  const edited=await revise({take,index:1,beat},{synthesize:async l=>{assert.equal(l.length,1);return providers.synthesize(l)}})
  assert.equal(edited.cues[2].pcm,take.cues[2].pcm)
  assert.deepEqual(edited.cues[0],take.cues[0])
  assert.ok(edited.frames>take.frames)
  const changed=await revise({take:edited,index:1,beat,camera:'pair'},{})
  assert.equal(changed.cues[1].camera,'pair')
})
test('输入观察与指定镜头一起进入模型，删掉角色标签',async()=>{
  let seen
  const response=await prepare({...project,images:['data:image/jpeg;base64,YQ=='],pins:[{shot:2,actor:'b',action:'nova'}]},{
    ...providers,generate:async({messages})=>{
      if(messages.length===1)return {value:{description:'桥边'}}
      seen=messages[1].content
      return {value:Object.fromEntries(Array.from({length:6},(_,i)=>['shot'+(i+1),i===1?{actor:'b',action:'nova',text:'小满：停！'}:line]))}
    }})
  assert.match(seen,/桥边/)
  assert.equal(response.cues[1].text,'停！')
  assert.equal(response.cues[1].skill,'nova')
})
