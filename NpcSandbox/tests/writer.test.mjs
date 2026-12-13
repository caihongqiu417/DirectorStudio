import {test} from 'node:test'
import assert from 'node:assert/strict'
import {compile,extend,plan,prepare,request,revise,validate} from '../sdk/index.mjs'
import {generate} from '../providers/model.mjs'

const cast=[{id:'a',name:'田禾',role:'小提琴手'},{id:'b',name:'林舟',role:'刚听完演出'}]
const script={story:'散场后第一次见面',cast}
const synthesize=async lines=>lines.map(l=>Buffer.alloc(l.text.length*1600,4))
const rows=['你也走这边？','在等你。','有事？','我还想听一遍。','哪一首？','刚才返场的那首。']
function sequence(lines=rows,overrides={}){
  return {model:'writer',value:Object.fromEntries(lines.map((text,i)=>[
    'shot'+(i+1),{actor:i%2?'b':'a',text,action:'speak',...overrides[i+1]}
  ]))}
}

test('角色外观跟角色编号独立，换位后保留配音，未指定的沿用原顺序',async()=>{
  let voices
  const swapped=[{...cast[0],appearance:'pilot'},{...cast[1],appearance:'scholar'},{id:'c',name:'周逸'}]
  const beats=swapped.map(({id},i)=>({actor:id,target:swapped[(i+1)%3].id,action:'speak',text:'好。'}))
  const take=await compile({cast:swapped},beats,{synthesize:lines=>{
    voices=lines.map(l=>l.voice)
    return synthesize(lines)
  }})
  assert.deepEqual(voices,[1,0,2])
  assert.equal(validate(take).cast[1].appearance,'scholar')
  assert.equal(Object.hasOwn(take.cast[2],'appearance'),false)
  assert.throws(()=>request({cast:[cast[0],{...cast[1],appearance:'constructor'}]}))
})

test('图像只交视觉模型，分拍只读观察，走近可以没有台词和配音',async()=>{
  const image='data:image/png;base64,YQ=='
  const calls=[]
  const take=await prepare({...script,images:[image],pins:[{shot:4,actor:'b',action:'approach'}]},{
    synthesize,generate:async({messages,schema})=>{
      calls.push(messages)
      if(schema.properties.description)return {model:'vision',value:{description:'台阶边有一只琴盒'}}
      return sequence(rows,{4:{action:'approach',text:''}})
    }
  })
  assert.equal(calls.length,2)
  assert.equal(calls[0][0].content[0].image_url.url,image)
  assert.ok(!JSON.stringify(calls[1]).includes(image))
  assert.match(calls[1][1].content,/琴盒/)
  assert.equal(take.visionModel,'vision')
  assert.equal(take.model,'writer')
  assert.equal(take.cues[3].pcm,'')
  assert.equal(take.cues[3].frames,36)
})

test('剧本草稿与最终配音分开，原生成器仍只接收六拍',async()=>{
  for(const workshop of [false,true]){
    const take=await prepare(script,{workshop,synthesize,generate:async({schema})=>{
      const response=sequence()
      assert.deepEqual(schema.required,[...(workshop?['roles','script']:[]),...Object.keys(response.value)])
      if(workshop){
        assert.deepEqual(schema.properties.roles.required,['purpose','reserved','ending'])
        assert.deepEqual(schema.properties.script.required,['beat1','beat2','beat3','beat4','beat5','beat6'])
        Object.assign(response.value,{roles:{purpose:'散场',reserved:'',ending:'再见'},
          script:Object.fromEntries(rows.map((s,i)=>['beat'+(i+1),s]))})
      }
      return response
    }})
    assert.deepEqual(take.cues.map(c=>c.text),rows)
    assert.equal(take.script,undefined)
    assert.equal(take.roles,undefined)
  }
})

test('重复台词在配音前返工，保留此前的线索、视觉观察和锁定镜头',async()=>{
  let calls=0,voices=0
  const input={...script,reference:'露天舞台',history:'a speak b 第三排有空位。\nb speak a 不用啦。\na speak b 好。',
    pins:[{shot:4,actor:'b',action:'approach'}]}
  const take=await prepare(input,{
    synthesize:lines=>{voices++;return synthesize(lines)},
    generate:async({messages,schema})=>{
      calls++
      assert.match(messages[1].content,/第三排有空位/)
      assert.match(messages[1].content,/露天舞台/)
      assert.deepEqual(schema.properties.shot4.properties.action.enum,['approach'])
      return sequence(calls===1?[rows[0],rows[1],rows[0].replace('？','。'),...rows.slice(3)]:rows,{4:{action:'approach'}})
    }
  })
  assert.equal(calls,2)
  assert.equal(voices,1)
  assert.equal(take.cues[2].text,'有事？')
})

test('重复返工仍未合格不能继续配音，双方可以互道同一句告别',async()=>{
  let calls=0
  await assert.rejects(prepare(script,{
    generate:async()=>{calls++;return sequence(Array(6).fill('明天见，早点来。'))},
    synthesize:()=>assert.fail('复读仍在继续，不应该开始配音')
  }),/重复了整句台词/)
  assert.equal(calls,2)
  const take=await prepare(script,{synthesize,generate:async()=>sequence([
    ...rows.slice(0,3),'……','明天见，路上小心。','明天见，路上小心。'
  ],{4:{action:'listen'}})})
  assert.equal(take.cues[3].text,'')
  assert.equal(take.cues[3].pcm,'')
})

test('只剩首拍可以换人时，保留已锁定的其余五拍',async()=>{
  const pins=[2,3,4,5,6].map(shot=>({shot,actor:'a',action:'speak'}))
  const {beats}=await plan({...script,pins},{generate:async({schema})=>{
    const response=sequence()
    for(const [key,beat] of Object.entries(response.value))beat.actor=schema.properties[key].properties.actor.enum[0]
    return response
  }})
  assert.deepEqual(beats.map(b=>b.actor),['b','a','a','a','a','a'])
})

test('续演返工时保留完整旧戏和原设，改单句能读到上下各两拍',async()=>{
  const take=await prepare(script,{generate:async()=>sequence(),synthesize})
  let calls=0
  const continuation=['我能借下琴吗？','我手里没琴啊。','你身后那把。','这把？','对。','好，我去问问。']
  const full=await extend({take,story:'借另一把琴'},{synthesize,generate:async({messages})=>{
    calls++
    assert.match(messages[1].content,/散场后第一次见面/)
    assert.match(messages[1].content,/你也走这边/)
    return sequence(calls===1?rows:continuation)
  }})
  assert.equal(calls,2)
  assert.equal(full.chapters[0].model,'writer')
  const edited=await revise({take:full,index:8,beat:full.cues[8],instruction:'指明琴的颜色'},{
    synthesize,generate:async({messages})=>{
      for(const line of [continuation[0],continuation[1],continuation[3],continuation[4],'借另一把琴','田禾对林舟','指明琴的颜色'])
        assert.ok(messages[1].content.includes(line))
      assert.ok(!messages[1].content.includes(continuation[5]))
      return {value:{text:'田禾：(放低声音)你身后棕色那把。'}}
    }
  })
  assert.equal(edited.cues[8].text,'你身后棕色那把。')
  for(let i=0;i<full.cues.length;i++)if(i!==8)assert.equal(edited.cues[i].pcm,full.cues[i].pcm)
})

test('拒绝绕过 schema 的动作与同一人自我对话',async()=>{
  const input={...script,cast:[...cast,{id:'c',name:'林晨'}]}
  const response=sequence()
  for(const beat of Object.values(response.value))beat.actor=beat.actor==='a'?'a>b':'b>c'
  const providers={generate:async()=>response}
  assert.equal((await plan(input,providers)).beats[1].target,'c')
  response.value.shot2.actor='b>b'
  await assert.rejects(plan(input,providers),/演员或动作/)
  response.value.shot2.actor='b>a'
  response.value.shot2.action='invisible'
  await assert.rejects(plan(input,providers),/演员或动作/)
})

test('已取消的请求不触发模型加载',async()=>{
  const signal=AbortSignal.abort()
  await assert.rejects(generate({messages:[],signal}),{name:'AbortError'})
})

test('已有远端配置沿用兼容接口，不额外传本地模型的模板设置',async t=>{
  const keys=['NPC_BASE_URL','NPC_MODEL','NPC_KEY']
  const original=keys.map(k=>process.env[k])
  t.after(()=>keys.forEach((k,i)=>{
    if(original[i]===undefined)delete process.env[k]
    else process.env[k]=original[i]
  }))
  Object.assign(process.env,{NPC_BASE_URL:'http://example.invalid/v1/',NPC_MODEL:'custom',NPC_KEY:'temporary'})
  const schema={type:'object',properties:{text:{type:'string'}},required:['text'],additionalProperties:false}
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    assert.equal(url,'http://example.invalid/v1/chat/completions')
    assert.equal(options.headers.Authorization,'Bearer temporary')
    const body=JSON.parse(options.body)
    assert.equal(body.model,'custom')
    assert.deepEqual(body.response_format.json_schema.schema,schema)
    assert.equal(body.chat_template_kwargs,undefined)
    return Response.json({choices:[{message:{content:'{"text":"我在等你。"}'}}]})
  })
  const result=await generate({messages:[{role:'user',content:'一句话'}],schema})
  assert.deepEqual(result,{model:'custom',value:{text:'我在等你。'}})
})
