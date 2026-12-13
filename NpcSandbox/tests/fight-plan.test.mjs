import {test} from 'node:test'
import assert from 'node:assert/strict'
import {request,plan,prepare,compile,revise,validate} from '../sdk/index.mjs'

const cast=[
  {id:'wind',name:'长风',team:'east'},
  {id:'mist',name:'雨霁',team:'east'},
  {id:'gate',name:'夜阑',team:'west',wardBy:'shade'},
  {id:'shade',name:'照影',team:'west'}
]
const scene={genre:'fantasy',story:'夺回云台。先找出替守将护阵的人。',cast,skills:['gust','frost']}
const team=id=>cast.find(p=>p.id===id).team
const synthesize=lines=>lines.map(({text})=>Buffer.alloc(text?1600:0,1))
const noModel=()=>assert.fail('指定完成的镜头不应再调用模型')
const image='data:image/png;base64,AAAA'

// Simulate a structured model response. Tests also inject illegal choices to
// verify that the SDK checks the returned data independently of the schema.
function reply(schema,change=()=>({})){
  const value={turn:'先破除护阵，再夺回云台。'}
  for(const [key,{properties:f}] of Object.entries(schema.properties)){
    if(!key.startsWith('shot'))continue
    const n=Number(key.slice(4))
    const pair=['wind>gate','gate>wind','mist>shade','shade>mist'][(n-1)%4]
    value[key]={pair:f.pair.enum.includes(pair)?pair:f.pair.enum[0],action:f.action.enum[0],
      ...(f.result?{result:f.result.enum[0],movement:f.movement.enum[0]}:{}),
      ...(f.text?{text:'当心！'}:{}),...change(n,f)}
  }
  return {value,model:'test-writer'}
}

test('自动战斗按 6 至 12 镜生成，招式限敌方，短句只占少数镜头',async()=>{
  for(const shotCount of [6,8,9,12]){
    const {beats}=await plan({...scene,shotCount},{generate:({schema})=>{
      const shots=schema.required.filter(k=>k.startsWith('shot'))
      assert.equal(shots.length,shotCount)
      for(const key of shots){
        const fields=schema.properties[key].properties
        assert.deepEqual(fields.action.enum,scene.skills)
        assert.equal(fields.pair.enum.length,8)
        for(const pair of fields.pair.enum){
          const [a,b]=pair.split('>')
          assert.notEqual(team(a),team(b))
        }
      }
      return reply(schema)
    }})
    assert.equal(beats.length,shotCount)
    assert.equal(beats.filter(b=>b.text).length,shotCount<9?2:3)
    assert.ok(beats.every(b=>b.action==='skill'&&scene.skills.includes(b.skill)))
    assert.deepEqual(new Set(beats.map(b=>b.actor)),new Set(cast.map(p=>p.id)))
  }
  for(const shotCount of [5,13])assert.throws(()=>request({...scene,shotCount}))
  assert.throws(()=>request({...scene,cast:cast.slice(0,2)}))
  assert.throws(()=>request({...scene,cast:[...cast.slice(0,3),{...cast[3],wardBy:'mist'}]}))
  await assert.rejects(plan({...scene,skills:[]},{generate:noModel}),/技能/)
})

test('整队漏演时只调整未指定的无声镜，保留原话和最后一招',async()=>{
  const pins=[{shot:4,actor:'wind',target:'gate',action:'frost',text:''}]
  const {beats}=await plan({...scene,shotCount:12,pins},{generate:({schema})=>
    reply(schema,()=>({pair:'wind>gate'}))})
  assert.deepEqual(new Set(beats.map(b=>b.actor)),new Set(cast.map(p=>p.id)))
  for(const b of beats){
    assert.notEqual(team(b.actor),team(b.target))
    if(b.text)assert.deepEqual([b.actor,b.target,b.text],['wind','gate','当心！'])
  }
  assert.deepEqual([beats[3].actor,beats[3].target,beats[3].skill],['wind','gate','frost'])
  assert.deepEqual([beats.at(-1).actor,beats.at(-1).target],['wind','gate'])
})

test('连续两镜同人同招腾空命中时只调整前一击，保留最后一击和指定镜',async()=>{
  const generate=({schema})=>reply(schema,n=>n<5?{}:{
    pair:'wind>shade',action:'frost',movement:'leap',result:'hit'
  })
  const move=b=>[b.actor,b.target,b.skill,b.result,b.leap,b.down,b.side]
  const final=['wind','shade','frost','hit',true,true,-1]
  const {beats}=await plan(scene,{generate})
  assert.deepEqual(move(beats[4]),['wind','shade','gust','block',false,false,1])
  assert.deepEqual(move(beats[5]),final)

  const pins=[{shot:5,actor:'wind',target:'shade',action:'frost',text:''}]
  const directions=[{shot:5,result:'hit',leap:true,down:false,side:1}]
  for(const lock of [{pins},{directions}]){
    const locked=await plan({...scene,...lock},{generate})
    assert.deepEqual(move(locked.beats[4]),['wind','shade','frost','hit',true,false,1])
    assert.deepEqual(move(locked.beats[5]),final)
  }
})

test('审校只改自动开口镜，去掉重复句和两字口令，保留指定原话及其余动作',async()=>{
  const pins=[{shot:3,actor:'mist',target:'shade',action:'frost',text:'先过石桥！'}]
  const input={...scene,shotCount:12,pins}
  const draft=await plan(input,{generate:({schema})=>reply(schema)})
  let calls=0
  const reviewed=await plan(input,{scriptReview:true,generate:({schema})=>{
    if(++calls===1)return reply(schema)
    assert.deepEqual(schema.required,['shot2','shot6','shot10'])
    return {value:{shot2:'夜阑：退到石门后！',shot6:'退到石门后。',shot10:'躲开！'}}
  }})
  assert.equal(calls,2)
  const actions=({text,...other})=>other
  assert.deepEqual(reviewed.beats.map(actions),draft.beats.map(actions))
  assert.deepEqual(reviewed.beats.flatMap((b,i)=>b.text?[[i+1,b.text]]:[]),
    [[2,'退到石门后！'],[3,'先过石桥！']])
})

test('审校结果与后续指定原话重复时把发言留给指定镜',async()=>{
  const pins=[{shot:4,actor:'shade',target:'mist',action:'gust',text:'快离开云台！'}]
  const {beats}=await plan({...scene,pins},{scriptReview:true,generate:({schema})=>
    schema.properties.turn?reply(schema):{value:{shot2:'快离开云台。',shot3:'这边有条路！'}}})
  assert.deepEqual(beats.map(b=>b.text),['','','这边有条路！','快离开云台！','',''])
})

test('全场无台词时开启审校也只编排一次，保持所有镜头无声',async()=>{
  let calls=0
  const take=await prepare({...scene,story:'全场无对白。'},{synthesize,scriptReview:true,generate:({schema})=>{
    assert.equal(++calls,1)
    return reply(schema,(_,f)=>f.text?{text:''}:{})
  }})
  assert.equal(calls,1)
  assert.ok(take.cues.every(c=>c.text===''&&c.pcm===''))
})

test('自动台词去掉自我呼喊，保留对同伴的呼救',async()=>{
  const {beats}=await plan(scene,{scriptReview:true,generate:({schema})=>
    schema.properties.turn?reply(schema):{value:{shot2:'夜阑！快退回来！',shot3:'长风！快退回来！'}}})
  assert.equal(beats[1].text,'')
  assert.equal(beats[2].text,'长风！快退回来！')
})

test('局部指定保留原话、同伴交流、落点和预演，未指定部分仍能自动编排',async()=>{
  const pins=[{shot:2,actor:'mist',target:'wind',action:'speak',text:'看身后！'},
    {shot:4,actor:'gate',target:'mist',action:'frost',text:''}]
  const directions=[{shot:4,result:'miss',leap:true,down:false,side:1}]
  const take=await prepare({...scene,pins,directions},{synthesize,generate:({schema})=>{
    const fields=schema.properties.shot4.properties
    assert.deepEqual(fields.pair.enum,['gate>mist'])
    assert.deepEqual(fields.action.enum,['frost'])
    assert.deepEqual(fields.movement.enum,['leap'])
    assert.deepEqual(fields.result.enum,['miss'])
    return reply(schema)
  }})
  assert.deepEqual(take.pins,pins)
  assert.deepEqual(take.directions,directions)
  assert.equal(take.cues[1].text,'看身后！')
  assert.equal(take.cues[3].pcm,'')
  const {result,leap,down,side}=take.cues[3].director
  assert.deepEqual({shot:4,result,leap,down,side},directions[0])
})

test('图片观察传给编排，命中护阵者前后反应不同，腾空与击倒随工程重开',async()=>{
  const description='云台上有两道发光的石环。'
  let calls=0
  const take=await prepare({...scene,images:[image]},{synthesize,generate:({schema,messages})=>{
    if(++calls===1){
      assert.equal(messages[0].content[0].image_url.url,image)
      return {model:'test-vision',value:{description}}
    }
    assert.ok(messages.at(-1).content.includes(description))
    return reply(schema,n=>n===6?{pair:'wind>gate',result:'hit',movement:'leap'}:
      n===1||n===3?{result:'hit'}:{result:'miss'})
  }})
  assert.equal(calls,2)
  assert.equal(take.reference,description)
  assert.equal(take.visionModel,'test-vision')
  assert.equal(take.model,'test-writer')
  assert.equal(take.preview,'hero')
  const reopened=validate(JSON.parse(JSON.stringify(take)))
  assert.deepEqual(reopened.cues.map(c=>c.director.result),['block','miss','hit','miss','miss','hit'])
  assert.ok(reopened.cues.slice(0,-1).every(c=>!c.director.down))
  assert.equal(reopened.cues.at(-1).director.leap,true)
  assert.equal(reopened.cues.at(-1).director.down,true)
  assert.equal(reopened.cues.at(-1).director.source,'stage')
  await plan({...scene,images:[image],reference:description},{generate:({schema,messages})=>{
    assert.ok(messages.at(-1).content.includes(description))
    return reply(schema)
  }})
})

test('全镜锁定时保留沉默和动作，有参考图也不再请求视觉或编排模型',async()=>{
  const pins=Array.from({length:6},(_,i)=>({shot:i+1,actor:'mist',target:'shade',action:'frost',text:i===2?'散开！':''}))
  const directions=pins.map(({shot})=>({shot,result:'miss',leap:false,down:false,side:-1}))
  const take=await prepare({...scene,images:[image],pins,directions},{generate:noModel,synthesize,scriptReview:true})
  assert.deepEqual(take.cues.map(c=>[c.actor,c.target,c.skill,c.text]),pins.map(p=>[p.actor,p.target,p.action,p.text]))
  assert.ok(take.cues.every(c=>c.director.result==='miss'&&!c.director.leap&&!c.director.down))
})

const friendly={actor:'wind',target:'mist',action:'skill',skill:'gust',text:''}
test('同队技能在指定镜和模型返回时都被拒绝',async()=>{
  const pins=[{shot:1,actor:'wind',target:'mist',action:'gust'}]
  await assert.rejects(plan({...scene,pins},{generate:noModel}),/敌方|同队|阵营/)
  await assert.rejects(plan(scene,{generate:({schema})=>reply(schema,n=>n===1?{pair:'wind>mist'}:{})}),/pair|敌方|同队|阵营/)
})
test('直接编译也不能越过战斗阵营限制',async()=>{
  await assert.rejects(compile(scene,[friendly],{synthesize}),/敌方|同队|阵营/)
})
test('重拍指定镜时不能把技能改为攻击队友',async()=>{
  const take=await prepare(scene,{generate:({schema})=>reply(schema),synthesize})
  await assert.rejects(revise({take,index:0,beat:friendly},{synthesize}),/敌方|同队|阵营/)
})

test('旧双人剧情仍按演员编号编排对白，保留每一镜的原句',async()=>{
  const lines=['石环交给你。','两枚都给我？','留一枚在云台。','我去放好。','别走西门。','我从东门回。']
  const {beats}=await plan({story:'两人商量石环的去处。',cast:cast.slice(0,2)},{generate:({schema})=>{
    const fields=schema.properties.shot1.properties
    assert.deepEqual(fields.actor.enum,['wind','mist'])
    assert.ok(fields.action.enum.includes('speak'))
    assert.equal(fields.pair,undefined)
    return {model:'dialogue',value:Object.fromEntries(lines.map((text,i)=>[
      'shot'+(i+1),{actor:cast[i%2].id,action:'speak',text}
    ]))}
  }})
  assert.deepEqual(beats.map(b=>b.text),lines)
  assert.ok(beats.every((b,i)=>b.target===cast[(i+1)%2].id))
})

test('旧剧情即使有技能和阵营字段仍沿用原动作规则',async()=>{
  const drama={cast,story:'两位同伴切磋。',skills:['gust'],preview:'hero'}
  for(const input of [drama,{...drama,genre:'drama'}]){
    const take=await compile(input,[{...friendly,result:'block',leap:true,down:true}],{synthesize})
    assert.equal(take.genre,undefined)
    assert.equal(take.cues[0].director.result,'block')
    assert.equal(take.cues[0].director.leap,undefined)
    assert.equal(take.cues[0].director.down,undefined)
  }
})
