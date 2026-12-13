import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {bindReports,compile,prepare,revise,pauseBefore,validate} from '../sdk/index.mjs'
import {performanceAt} from '../sdk/performance.mjs'
import {subtitleAt} from '../sdk/rhythm.mjs'
const read=name=>JSON.parse(readFileSync(new URL('../examples/'+name+'.json',import.meta.url)))
const spec=read('afterbell')
const source=read('storm.take')
const noVoice={synthesize:()=>assert.fail('不应重新配音')}
const local={workshop:true,synthesize:lines=>lines.map(l=>Buffer.alloc(l.text?38400:0,43))}
test('AI 照念旧词时只补缺句，二次仍未改动则保持原片',async()=>{
  const index=4
  const {actor,target,text,action}=source.cues[index]
  const input={take:source,index,beat:{actor,target,action,text},instruction:'向对方确认明天什么时候到。'}
  const prompts=[]
  const take=await revise(input,{...local,generate:async({messages})=>{
    prompts.push(messages.at(-1).content)
    return {value:{text:prompts.length===1?text:'明天几点到？'}}
  }})
  assert.equal(prompts.length,2)
  assert.ok(prompts[0].includes(text)&&!prompts[1].includes(text))
  assert.ok(prompts[1].includes(input.instruction))
  assert.equal(take.cues[index].text,'明天几点到？')
  for(let i=0;i<6;i++)if(i!==index)assert.equal(take.cues[i].pcm,source.cues[i].pcm)
  await assert.rejects(()=>revise(input,{...noVoice,generate:async()=>({value:{text}})}),/没有改动台词/)
})
test('舞台技能和表演指令经过生成、审稿和编排，保留出手时间',async()=>{
  let calls=0
  const take=await prepare(spec,{...local,scriptReview:true,generate:async({schema})=>{
    calls++
    assert.deepEqual(schema.properties.shot2.properties.result.enum,['miss'])
    assert.deepEqual(schema.properties.shot4.properties.result.enum,['block'])
    assert.ok(schema.properties.shot6.properties.reaction)
    const value=Object.fromEntries(spec.pins.map(({actor,action,shot})=>['shot'+shot,{actor,action,text:'第'+shot+'句',reaction:'stunned',result:'hit'}]))
    return {value,model:'schema'}
  }})
  assert.equal(calls,2)
  assert.equal(take.cues[1].director.result,'miss')
  assert.equal(take.cues[1].director.release,.87)
  assert.equal(take.cues[3].director.release,1.12)
  assert.equal(take.cues[3].director.result,'block')
  assert.equal(take.cues[4].leadFrames,12)
  assert.equal(take.cues[5].reaction,'stunned')
  const manual=await compile(spec,source.cues,local)
  validate(manual)
  assert.equal(manual.cues[1].director.source,'stage')
  await assert.rejects(()=>compile({...spec,directions:[{shot:4,result:'fake'}]},source.cues,local))
})
test('开口停顿可逆，声音和字幕同帧，重拍换机位不会累加留白',async()=>{
  const c=source.cues[4],n=c.leadFrames
  assert.ok(n>0)
  assert.equal(subtitleAt(c,c.frame+n-1),'')
  assert.equal(subtitleAt(c,c.frame+n),c.text)
  const trimmed=pauseBefore(source,4,0)
  assert.equal(trimmed.frames,source.frames-n)
  assert.equal(trimmed.cues[5].frame,source.cues[5].frame-n)
  assert.equal(trimmed.cues[5].pcm,source.cues[5].pcm)
  const back=pauseBefore(trimmed,4,n)
  assert.deepEqual(back,source)
  const {actor,target,action,text}=c
  const moved=await revise({take:source,index:4,beat:{actor,target,action,text},camera:'pair'},noVoice)
  assert.equal(moved.frames,source.frames)
  assert.equal(moved.cues[4].pcm,c.pcm)
  assert.equal(moved.cues[4].leadFrames,n)
  assert.throws(()=>pauseBefore(source,3,4))
  assert.throws(()=>pauseBefore(source,5,-1))
  const changed=await revise({take:source,index:4,beat:{actor,target,action,text:'你刚才说什么？'}},local)
  assert.equal(changed.cues[4].leadFrames,n)
  assert.equal(changed.cues[5].pcm,source.cues[5].pcm)
})
test('听者怔住不再微笑点头，局部重拍保留表演',async()=>{
  const c=source.cues.at(-1)
  const at=source.frames-24
  const p=performanceAt(source,at,c.target)
  assert.ok(p.brow>.25&&p.jaw>.08&&p.smile===0)
  const t=await revise({take:source,index:5,beat:{actor:c.actor,target:c.target,action:'speak',text:c.text}},noVoice)
  assert.equal(t.cues[5].reaction,'stunned')
  assert.equal(t.cues[5].pcm,c.pcm)
})
test('换机位保留真实接触，换技能或目标则丢弃旧接触',async()=>{
  const c=source.cues[3]
  const identity={index:3,actor:c.actor,target:c.target,skill:c.skill}
  const take=bindReports(source,[{...identity,result:'hit',releaseFrame:c.frame+34,contactFrame:c.frame+47}])
  const beat={actor:c.actor,target:c.target,skill:c.skill,action:c.action,text:c.text}
  const a=await revise({take,index:3,beat,camera:'close'},noVoice)
  assert.deepEqual(a.cues[3].director,take.cues[3].director)
  const b=await revise({take,index:3,beat:{...beat,skill:source.cues[1].skill}},noVoice)
  assert.equal(b.cues[3].director.source,'stage')
  assert.equal(b.cues[3].director.result,'unknown')
  assert.ok(!b.directions.some(d=>d.shot===4))
  assert.equal(b.cues[1].director.result,'miss')
  assert.ok(b.cues[3].director.release===.87)
  const d=await revise({take,index:3,beat:{...beat,actor:c.target,target:c.actor}},local)
  assert.equal(d.cues[3].director.result,'unknown')
})
