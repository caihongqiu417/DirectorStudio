import {test} from 'node:test'
import assert from 'node:assert/strict'
import {prepare,revise,validate} from '../sdk/index.mjs'
const cast=[{id:'a',name:'许岚'},{id:'b',name:'许冬'}]
const story='许冬是摊主，许岚预订明天的面。'
const input={cast,story,pins:[{shot:4,actor:'b',action:'approach'}]}
test('复核独立对照原设，演员锁定，配音只收到终稿。保留末镜的反应时间',async()=>{
  let calls=0
  const providers={workshop:true,scriptReview:true,
    generate:async({messages,schema})=>{
      const review=++calls===2
      if(review){
        assert.ok(messages[1].content.includes(story))
        assert.match(messages[1].content,/写反/)
        assert.ok(!messages[1].content.includes('提纲秘密'))
        assert.deepEqual(schema.properties.shot4.properties.actor.enum,['b'])
        assert.deepEqual(schema.properties.shot4.properties.action.enum,['approach'])
      }
      const text=review?['面太咸了。','汤怎么也没了？','我饿。','','明天留一碗。','还坐这儿？']:['写反','','','','','']
      return {model:'test',value:{roles:'提纲秘密',...Object.fromEntries(text.map((line,i)=>[
        'shot'+(i+1),{actor:i%2?'b':'a',action:i===3?'approach':'speak',text:line,attitude:i===2?'avoid':'auto'}]))}}
    },
    synthesize:async lines=>{
      assert.ok(!lines.some(s=>s.text==='写反'))
      return lines.map(s=>Buffer.alloc(s.text.length?48000:0))
    }}
  const t=validate(await prepare(input,providers))
  assert.equal(calls,2)
  assert.equal(t.cues[2].attitude,'avoid')
  assert.equal(t.cues.at(-1).tailFrames,24)
  assert.equal(t.cues[0].frames,35)
  assert.equal(t.cues.at(-1).frames,59)
  const edited=await revise({take:t,index:2,beat:{...t.cues[2],text:'我真饿。'}},providers)
  assert.equal(edited.cues[2].attitude,'avoid')
  assert.equal(edited.frames,t.frames)
  assert.equal(calls,2)
})
test('新编排不会拉长最后一拍的外部技能',async()=>{
  const t=await prepare({...input,pins:[],skills:['blink'],skillSeconds:{blink:.8+.9},
    beats:[{actor:'a',target:'b',action:'skill',skill:'blink',text:''}]},
    {workshop:true,scriptReview:true,synthesize:async()=>[Buffer.alloc(0)]})
  assert.equal(t.frames,51)
  assert.equal(t.cues[0].tailFrames,undefined)
})
