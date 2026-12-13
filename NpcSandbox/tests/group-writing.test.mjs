import {test} from 'node:test'
import assert from 'node:assert/strict'
import {compile,extend,plan,prepare,request,revise,validate} from '../sdk/index.mjs'

const cast=[
  {id:'a',name:'小唐',role:'要把书送到车上',look:'azurite'},
  {id:'b',name:'周师傅',role:'司机，知道路况',look:'cinnabar'},
  {id:'c',name:'许宁',role:'负责推车',look:'harborWoman'},
  {id:'d',name:'何叔',role:'门卫，负责开门',look:'harborMan'}
]
const rows=[
  ['a>b','周师傅，车怎么还没来？'],
  ['b>a','东门修路，车开不进来。'],
  ['a>b','周师傅，西门能走吗？'],
  ['b>a','能，我就停在西门。'],
  ['a>c','西门有台阶，书怎么运过去？'],
  ['c>a','我推车走旁边的坡道。'],
  ['c>d','何叔，坡道那扇门能开吗？'],
  ['d>c','开好了，门槛也卸了。'],
  ['a>b','周师傅，改在西门装车，我来搬书。'],
  ['b>a','书都装上了，你也上车吧。']
]
const input={story:'四个人商量怎么把书运上车，最后在西门装好。',cast,shotCount:10,
  pins:[{shot:1,actor:'a',target:'b',action:'speak',text:rows[0][1]},
    {shot:9,actor:'a',target:'b',action:'speak'}]}
const response=(lines=rows)=>({model:'test',value:Object.fromEntries(lines.map(([actor,text,action='speak'],i)=>[
  'shot'+(i+1),{actor,action,text,attitude:'auto'}
]))})
const synthesize=lines=>lines.map(l=>Buffer.alloc(l.text?1600:0,l.voice+1))
const voices=take=>take.cues.map(c=>Buffer.from(c.pcm,'base64')[0]-1)

test('自动编排后第三人抢答，复核先于配音，走位对象和动作不改',async()=>{
  const lines=rows.map(r=>r.slice())
  lines[4][2]='approach'
  let calls=0
  const take=await prepare({...input,pins:[]},{workshop:true,scriptReview:true,synthesize:items=>{
    assert.equal(calls,3)
    assert.equal(items[1].text,'东门修路，车开不进来。')
    return synthesize(items)
  },generate:({schema,messages})=>{
    if(++calls===1)return {model:'test',value:Object.fromEntries(lines.map(([actor],i)=>[
      'shot'+(i+1),{actor:i===1?'c>a':actor,action:i===4?'approach':'speak',intent:'搬书的第'+(i+1)+'步'}
    ]))}
    if(calls===2){
      const draft=response(lines)
      draft.value.shot2.text='我开的车刚到。'
      return draft
    }
    assert.match(messages[1].content,/小唐问周师傅/)
    assert.doesNotMatch(messages[1].content,/我开的车刚到/)
    assert.deepEqual(schema.properties.facts.required,cast.map(p=>p.id))
    assert.deepEqual(schema.properties.shot2.properties.actor.enum,['b>a'])
    assert.deepEqual(schema.properties.shot5.properties.actor.enum,['a>c'])
    assert.deepEqual(schema.properties.shot5.properties.action.enum,['approach'])
    assert.ok(schema.properties.shot2.properties.actor.enum.includes('b>a'))
    return response(lines)
  }})
  assert.equal(take.cues[1].actor,'b')
  assert.equal(take.cues[4].action,'approach')
})

test('四人空排先按故事分配任务，再写原话，保留无声动作和施法结果',async()=>{
  let calls=0
  const take=await prepare({...input,pins:[],preview:'hero',skills:['rain']},{workshop:true,scriptReview:true,synthesize,generate:({schema,messages})=>{
    if(++calls===1){
      assert.ok(schema.properties.shot1.properties.intent)
      assert.deepEqual(schema.required.slice(0,3),['shot10','shot9','shot1'])
      return {model:'stage',value:Object.fromEntries(rows.map(([actor],i)=>['shot'+(i+1),{
        actor,action:i===6?'rain':i===9?'listen':'speak',intent:'搬书的第'+(i+1)+'步',result:i===6?'miss':'unknown'
      }]))}
    }
    assert.equal(schema.properties.shot1.properties.actor,undefined)
    assert.match(messages[1].content,/搬书的第4步/)
    return response()
  }})
  assert.equal(calls,2)
  assert.equal(take.pins.length,0)
  assert.deepEqual(take.cues.map(c=>[c.actor,c.target]),rows.map(r=>r[0].split('>')))
  assert.equal(take.cues[6].director.result,'miss')
  assert.equal(take.cues[9].text,'')
  assert.equal(take.cues[9].pcm,'')
})

test('全场都给了意图时只生成对白，保留动作和沉默，称呼不得替换导演原话',async()=>{
  const pins=rows.map(([pair],i)=>{
    const [actor,target]=pair.split('>')
    return {shot:i+1,actor,target,action:i===4?'approach':'speak',intent:'安排搬书第'+(i+1)+'步'}
  })
  pins[0].text='小唐，我来问车的事。'
  pins[9].text=''
  let requests=0
  const take=await prepare({...input,pins,weather:'rain'},{scriptReview:true,synthesize,generate:({messages,schema})=>{
    requests++
    assert.match(messages[1].content,/安排搬书第5步/)
    assert.equal(schema.properties.shot1.properties.actor,undefined)
    const draft=response()
    draft.value.shot2.text='周师傅，东门修路，车开不进来。'
    return draft
  }})
  assert.equal(requests,1)
  assert.equal(take.weather,'rain')
  assert.equal(take.cues[0].text,pins[0].text)
  assert.equal(take.cues[1].text,rows[1][1])
  assert.equal(take.cues[4].action,'approach')
  assert.equal(take.cues[9].pcm,'')
  assert.deepEqual(take.pins,pins)
  assert.throws(()=>request({...input,pins:[{...pins[0],intent:'意'.repeat(161)}]}))
})

test('十镜审稿保留谁对谁说话，纠正答话人，锁定原句并精简连续称呼',async()=>{
  let calls=0
  const take=await prepare(input,{workshop:true,scriptReview:true,synthesize,generate:({schema,messages})=>{
    const fields=schema.properties
    assert.deepEqual(fields.shot1.properties.actor.enum,['a>b'])
    assert.deepEqual(fields.shot1.properties.text.enum,[rows[0][1]])
    assert.deepEqual(fields.shot9.properties.actor.enum,['a>b'])
    assert.match(messages[0].content,/shot10/)
    assert.ok(messages[1].content.includes(rows[0][1]))
    const draft=response()
    draft.value.shot1.text='不应改掉导演锁定的原话'
    if(++calls===1){
      assert.ok(fields.roles&&!fields.script)
      draft.value.roles={purpose:'初稿填错的提纲'}
      draft.value.shot2.actor='c>a'
    }else{
      assert.deepEqual(schema.required,['facts',...Object.keys(draft.value)])
      assert.deepEqual(fields.facts.required,cast.map(p=>p.id))
      assert.ok(fields.shot2.properties.attitude&&!fields.shot2.properties.blocking)
      assert.doesNotMatch(messages[1].content,/许宁\(c\) 对 小唐\(a\)|东门修路/)
      assert.match(messages[0].content,/第一人称/)
      assert.doesNotMatch(messages[1].content,/初稿填错|不应改掉/)
    }
    return draft
  }})
  assert.equal(calls,2)
  assert.equal(take.shotCount,10)
  assert.deepEqual(take.cues.map(b=>b.actor+'>'+b.target),rows.map(r=>r[0]))
  assert.deepEqual(take.cues.map(b=>b.text),rows.map((r,i)=>i===2?'西门能走吗？':r[1]))
  assert.deepEqual(voices(take),[0,1,0,1,0,2,2,3,0,1])
  assert.deepEqual(validate(JSON.parse(JSON.stringify(take))),take)
})

test('漏掉第四位演员时先给他留出回答的拍子，已指定的其他镜头不动',async()=>{
  let calls=0,reads=0
  const take=await prepare(input,{generate:({schema,messages})=>{
    const reply=response()
    if(++calls===1)reply.value.shot8.actor='c>a'
    else{
      assert.deepEqual(schema.properties.shot8.properties.actor.enum,['d>a','d>b','d>c'])
      assert.deepEqual(schema.properties.shot9.properties.actor.enum,['a>b'])
      assert.match(messages[1].content,/第8拍让何叔/)
    }
    return reply
  },synthesize:lines=>{reads++;return synthesize(lines)}})
  assert.equal(calls,2)
  assert.equal(reads,1)
  assert.equal(take.cues[7].actor,'d')
  assert.equal(take.cues[7].target,'c')
  const invalid=response()
  invalid.value.shot1.actor='a>c'
  await assert.rejects(plan(input,{generate:()=>invalid}),/演员或动作/)
})

test('三人八镜，未说完的话在配音前返工，明确锁定的停顿或原话允许保留',async()=>{
  const lines=[...rows.slice(0,6),...rows.slice(8)]
  const group={...input,cast:cast.slice(0,3),pins:[],shotCount:8}
  const incomplete=response(lines)
  incomplete.value.shot5.text='可是……'
  await assert.rejects(prepare(group,{generate:()=>incomplete,synthesize:()=>assert.fail('不得配音')}),/第5拍.*半句/)
  const pins=[{shot:5,actor:'a',target:'c',action:'speak',text:'可是……'},
    {shot:8,actor:'b',target:'a',action:'listen',text:''}]
  const take=await prepare({...group,pins},{synthesize,generate:({schema})=>{
    assert.deepEqual(schema.properties.shot8.properties.text.enum,[''])
    const r=response(lines)
    r.value.shot8.action='listen'
    return r
  }})
  assert.equal(take.cues.length,8)
  assert.equal(take.cues[4].text,'可是……')
  assert.equal(take.cues[7].pcm,'')
  assert.equal(take.cues[7].text,'')
})

test('第十二镜可指定技能、预演结果和受招人，旧版默认六镜，非法输入在生成前拒绝',async()=>{
  const pin={shot:12,actor:'b',target:'c',action:'spark',text:''}
  const spec={...input,preview:'hero',skills:['spark'],shotCount:12,pins:[pin],directions:[{shot:12,result:'miss'}]}
  const take=await prepare(spec,{workshop:true,synthesize,generate:({schema})=>{
    const props=schema.properties.shot12.properties
    assert.deepEqual(props.actor.enum,['b>c'])
    assert.deepEqual(props.result.enum,['miss'])
    assert.ok(props.reaction&&!schema.properties.shot6.properties.reaction)
    return response([...rows,['c>b','把车灯打开吧。'],['b>c','','spark']])
  }})
  assert.equal(take.cues.length,12)
  assert.equal(take.cues.at(-1).skill,'spark')
  assert.equal(take.cues.at(-1).director.result,'miss')
  assert.equal(request({cast}).shotCount,6)
  for(const shotCount of [5,7.2,13,'8',null])assert.throws(()=>request({shotCount}),/镜/)
  for(const bad of [{target:'x'},{target:'b'},{shot:13},{text:'字'.repeat(121)},{text:null}])
    assert.throws(()=>request({...spec,pins:[{...pin,...bad}]}))
  for(const bad of [{look:'constructor'},{voiceIndex:4},{voiceIndex:-1},{voiceIndex:'2'},{voiceIndex:.5}])
    assert.throws(()=>request({cast:[{...cast[0],...bad},cast[1]]}))
})

test('明确选择优先，同组剩余声线在只重拍一镜和换对手后仍相同',async()=>{
  const people=cast.map((p,i)=>({...p,appearance:i%2?'pilot':'scholar'}))
  people[0].voiceIndex=2
  people[3].voiceIndex=1
  const pins=[{shot:8,actor:'d',target:'c',action:'speak',text:rows[7][1]}]
  const spec={...input,cast:people,pins}
  const take=await prepare(spec,{generate:()=>response(),synthesize})
  assert.deepEqual(voices(take),[2,3,2,3,2,0,0,1,2,3])
  const compiled=await compile(spec,take.cues,{synthesize})
  assert.deepEqual(compiled.cues,take.cues)
  assert.deepEqual(compiled.cast,people)
  const moved=await revise({take,index:7,beat:{...take.cues[7],target:'a'}},{})
  assert.equal(moved.pins[0].target,'a')
  assert.deepEqual(voices(moved),voices(take))
  const text='门开了，我在坡道口等你。'
  const edited=await revise({take:moved,index:7,beat:{actor:'d',action:'speak',text}},{synthesize:lines=>{
    assert.deepEqual(lines,[{voice:1,text,action:'speak'}])
    return synthesize(lines)
  }})
  assert.equal(edited.cues[7].target,'a')
  assert.deepEqual(edited.pins,[{...pins[0],target:'a',text}])
  assert.deepEqual(take.pins,pins)
})

test('续演沿用十镜和四人，可另选八镜，改第二段不误改第一段的锁定',async()=>{
  const take=await prepare(input,{generate:()=>response(),synthesize})
  const story='到了图书馆，四人再商量如何卸书。'
  const next=rows.map(([pair],i)=>[pair,'卸书的第'+(i+1)+'步。'])
  const full=await extend({take,story},{synthesize,generate:({schema,messages})=>{
    assert.equal(schema.required.length,10)
    assert.ok(schema.properties.shot1.properties.actor.enum.length>1)
    assert.match(messages[1].content,/c speak d 何叔/)
    return response(next)
  }})
  assert.deepEqual(full.cues.slice(0,10),take.cues)
  assert.equal(full.cues[10].frame,take.frames)
  assert.deepEqual(voices(full).slice(10),voices(take))
  assert.deepEqual(full.cast,take.cast)
  const shorter=await extend({take:full,story:'把书送回书架。',shotCount:8},{
    synthesize,generate:()=>response(next.slice(0,8).map(([pair],i)=>[pair,'上架的第'+(i+1)+'步。']))
  })
  assert.deepEqual(shorter.chapters.map(c=>c.shotCount),[10,8])
  assert.equal(shorter.cues.length,28)
  const edited=await revise({take:shorter,index:10,beat:shorter.cues[10],instruction:'问清往哪搬'},{
    synthesize,generate:({messages})=>{
      assert.ok(messages[1].content.includes(story))
      assert.match(messages[1].content,/小唐对周师傅/)
      return {value:{text:'这批书要往哪搬？'}}
    }
  })
  assert.deepEqual(edited.cues.slice(0,10),take.cues)
  assert.deepEqual(edited.pins,take.pins)
  const more=await extend({take:edited,story:'检查最后一排。'},{
    synthesize,generate:()=>response(next.slice(0,8).map(([pair],i)=>[pair,'检查的第'+(i+1)+'步。']))
  })
  assert.equal(more.cues.length,36)
  await assert.rejects(extend({take:more,story},{generate:()=>assert.fail('超过上限不得生成')}),/40 镜/)
})
