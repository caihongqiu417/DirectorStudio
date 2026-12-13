import {test} from 'node:test'
import assert from 'node:assert/strict'
import {blank} from '../sdk/model.js'
import {compile} from '../sdk/compiler.js'
import {Session} from '../sdk/session.js'
import type {Provider,Task} from '../sdk/planner.js'
import {adjustPattern,suggestPattern} from '../sdk/pattern-intent.js'
import {bloomChoices} from '../sdk/plant-brief.js'
import type {Item} from '../sdk/library.js'

const site=compile(blank())
const dry:Provider=async()=>{throw Error('不应调用模型')}
const answer=(plan:unknown):Provider=>async()=>({model:'mock',plan})
const grammar=(task:Task)=>task.schema.properties as Record<string,any>

test('花色从项目和素材标注读取，不把花穗、花瓶或带否定的要求当成单色限制',()=>{
  const base={category:'林下',height:.3,radius:.1,solid:false,source:'procedural'} as const
  const options:Item[]=[
    {...base,id:'z1',name:'金黄色春菊',wildflower:{form:'daisy',pigment:'#ffbd08'}},
    {...base,id:'z2',name:'晨星',wildflower:{form:'cup',pigment:'#fffefa'}},
    {...base,id:'z3',name:'白芒',wildflower:{form:'plume',pigment:'#fffaf0'}},
    {...base,id:'z4',name:'白色小花',source:'project'},
  ]
  assert.deepEqual(bloomChoices(options,'我想来一排黄花')?.map(x=>x.id),['z1'])
  assert.deepEqual(bloomChoices(options,'铺点小白花吧')?.map(x=>x.id),['z2','z4'])
  for(const text of ['不想要白花','黄花和白花','白花瓶','换成黄花','金黄色春菊','黄花园'])
    assert.equal(bloomChoices(options,text),undefined,text)
  assert.throws(()=>bloomChoices(options,'要点蓝花'),/没有标明/)
})

test('追改预览只给出点名的控件，原来的素材、款式和变化量留在面板里',()=>{
  const preview={pieces:[{asset:'a',variant:2,tint:'#aabbcc'},{asset:'b',variant:1}],
    count:12,facing:'inward',variation:.2}
  for(const [text,edit] of [
    ['改成八件',{count:8}],['变成 8',{count:8}],['３',{count:3}],
    ['一共六个，都朝左',{count:6,facing:'left'}],['再转向外侧',{facing:'outward'}],
    ['面向圈内',{facing:'inward'}],['总数调到一百零六，面向前方。',{count:106,facing:'forward'}],
    ['都改为朝右边儿，合计１２件',{count:12,facing:'right'}],
    ['调整成一百二十八件面向圆心',{count:128,facing:'inward'}],
    ['固定朝向',{facing:'fixed'}],
  ] as const){
    const patch=adjustPattern(true,text)
    assert.deepEqual(patch,edit,text)
    assert.deepEqual({...preview,...patch},{...preview,...edit},text)
  }
  assert.deepEqual(adjustPattern(false,'两件'),{count:2})
  assert.deepEqual(adjustPattern(false,'都朝终点'),{facing:'forward'})
})

test('包含实体、颜色、相对增量、含糊或否定时不局部截取数量或方向',()=>{
  for(const text of [
    '八件木箱','八件，换成蓝色','八盏红灯','枫树朝左','木箱8','改成八件木箱，面向圈内',
    '改成八件，左边放一个花盆','朝右，变成三把长椅','换个款式，朝右','一共8个，大小不变',
    '改成八件左右','七八个','改成8到10个','大概六个','朝左还是朝右','朝外吗','8？',
    '不要八件','不是八件，是六件','别面向圈内','不转向','变成八个，都不要朝左',
    '再加两个','再摆八个','少放三件','一共8个，另加3个','改成两排','间隔三米',
    '改成8.5件','-6','1 2','朝左，朝右','8件，6件','','  ',
  ])assert.equal(adjustPattern(true,text),undefined,text)
})

test('明确的局部追改同样遵守笔迹类型和件数范围',()=>{
  for(const [closed,text] of [[false,'一个'],[true,'变成两件'],[true,'改成129'],[false,'0']] as const)
    assert.throws(()=>adjustPattern(closed,text),/128/)
  for(const text of ['再转向外侧','面向圈内','六个都朝圆心'])
    assert.throws(()=>adjustPattern(false,text),/画一个圈/)
  assert.equal(adjustPattern(false,'面向圈内的八棵树'),undefined)
})

test('沿线指定件数只交给规划器素材目录，不发送场景或几何位置',async()=>{
  const s=new Session({...blank(),story:'内部草稿',nodes:[{id:'priv',name:'手排造型',
    position:[-31,0,34],body:{kind:'shape'}}]})
  const snapshot=s.world,request='沿这条线摆六棵枫树'
  const result=await suggestPattern(compile(snapshot),false,request,async task=>{
    assert.equal(task.messages[1].content,request)
    assert.doesNotMatch(JSON.stringify(task),/手排造型|内部草稿|priv/)
    const p=grammar(task)
    assert.deepEqual(Object.keys(p).sort(),['assets','count'])
    assert.equal(task.schema.additionalProperties,false)
    assert.deepEqual(p.count.enum,[6])
    assert.equal(p.assets.maxItems,1)
    assert.ok(p.assets.items.enum.includes('maple'))
    return {model:'mock',plan:{assets:['maple']}}
  })
  assert.deepEqual(result,{assets:['maple'],count:6})
  assert.equal(s.world,snapshot)
  assert.equal(s.preview,undefined)
})

test('圈上的交替顺序由原话指定，明确总数与朝向不会被另一组数字或模型猜值替换',async()=>{
  const result=await suggestPattern(site,true,'灯和长椅隔着摆一圈，一共八件，朝里面',async task=>{
    const p=grammar(task)
    assert.deepEqual(p.count.enum,[8])
    assert.deepEqual(p.facing.enum,['inward'])
    assert.equal(p.assets.maxItems,2)
    return {model:'mock',plan:{assets:['lamp','bench'],count:4,facing:'outward'}}
  })
  assert.deepEqual(result,{assets:['lamp','bench'],count:8,facing:'inward'})
  assert.deepEqual(await suggestPattern(site,true,'长椅、木灯笼、木箱交替围一圈，合计１２件，都向外',
    answer({assets:['crate','lantern','bench']})),{assets:['bench','lantern','crate'],count:12,facing:'outward'})
})

test('没要求更改的面板参数不接受额外猜值，方向候选遵守开放笔迹',async()=>{
  assert.deepEqual(await suggestPattern(site,true,'沿圈摆一排灯笼，间隔三米',async task=>{
    assert.deepEqual(Object.keys(grammar(task)),['assets'])
    return {model:'mock',plan:{assets:['lantern'],count:3,facing:'forward'}}
  }),{assets:['lantern']})
  assert.deepEqual(await suggestPattern(site,false,'长椅一排，全部正对着笔画的尽头',async task=>{
    assert.ok(!grammar(task).facing.enum.includes('inward'))
    return {model:'mock',plan:{assets:['bench'],facing:'forward'}}
  }),{assets:['bench'],facing:'forward'})
})

test('口语数量、百位、全角数字与朝向，线圈和米数都不是件数',async()=>{
  const provider=answer({assets:['bench']})
  for(const [text,count,facing] of [
    ['给我摆两张长椅吧，朝左边儿',2,'left'],
    ['沿这笔放十把长椅，朝右',10,'right'],
    ['摆一排长椅，距离三米，一共十一件，保持原来的方向',11,'fixed'],
    ['放一百零六张长椅，都面向前方',106,'forward'],
    ['一共一百二十八件长椅，朝终点',128,'forward'],
    ['长椅共 １２ 把，面朝右侧',12,'right'],
  ] as const)assert.deepEqual(await suggestPattern(site,false,text,provider),{assets:['bench'],count,facing})
  for(const text of ['沿这一条线摆一排长椅','一圈长椅，间隔两米','长椅，数量先不定'])
    assert.deepEqual(await suggestPattern(site,true,text,provider),{assets:['bench']})
})

test('拒绝超出上下限、数量矛盾、无效方向和空白请求',async()=>{
  for(const [closed,text] of [[false,'摆一个物件'],[true,'两张长椅'],[false,'一共129件'],
    [true,'摆两百盆花'],[false,'摆 3.5 个箱子'],[false,'总共八件，合计十二件']] as const)
    await assert.rejects(suggestPattern(site,closed,text,dry),/128|总数|总件数/)
  await assert.rejects(suggestPattern(site,false,'沿线摆木箱，朝里',dry),/画一个圈/)
  await assert.rejects(suggestPattern(site,true,'木箱面向左，面向右',dry),/方向/)
  await assert.rejects(suggestPattern(site,false,'   ',dry),/摆什么/)
})

test('大目录中的自有素材可按原名指定，只引用已有 ID，不发送路径和附件',async()=>{
  const assets=Array.from({length:140},(_,i)=>({id:'custom_'+i,name:'模型'+i,hash:i.toString(16).padStart(64,'0'),
    height:1,radius:1,source:'个人目录/未公开',license:'自用'}))
  assets.at(-1)!.name='雨棚甲'
  const custom=compile(new Session({...blank(),assets}).world)
  const result=await suggestPattern(custom,false,'摆十四座雨棚甲',async task=>{
    assert.ok(grammar(task).assets.items.enum.includes('custom_139'))
    assert.match(JSON.stringify(task),/雨棚甲/)
    assert.doesNotMatch(JSON.stringify(task),/个人目录|未公开/)
    return {model:'mock',plan:{assets:['custom_139']}}
  })
  assert.deepEqual(result,{assets:['custom_139'],count:14})
})

test('不可信输出不能带入坐标、编辑动作或虚构素材，约束失败只重试一次',async()=>{
  for(const invalid of [
    {assets:['missing']},{assets:['maple'],at:[16,34]},{assets:['maple'],actions:[{action:'remove'}]},
    {assets:['bench'],count:1.5},{assets:['bench'],count:129},{assets:['bench'],facing:'inward'},
    {assets:['bench','lamp','maple','crate','plant']},
  ]){
    let calls=0
    await assert.rejects(suggestPattern(site,false,'摆一些物件',async()=>{
      calls++
      return {model:'mock',plan:invalid}
    }),/素材库|朝向|总件数|128/)
    assert.equal(calls,2)
  }
  await assert.rejects(suggestPattern(site,false,'摆几个找不到的东西',answer({assets:[]})),/没找到/)
  await assert.rejects(suggestPattern(site,false,'灯笼和木箱交替摆',answer({assets:['lantern']})),/交替/)
  let attempts=0
  const fixed=await suggestPattern(site,false,'按顺序摆四件',async task=>{
    attempts++
    if(attempts===1)return {model:'bad',plan:{assets:['not-in-world']}}
    assert.match(String(task.messages.at(-1)!.content),/未通过检查/)
    return {model:'mock',plan:{assets:['lamp','bench','maple','crate']}}
  })
  assert.deepEqual(fixed,{assets:['lamp','bench','maple','crate'],count:4})
})

test('取消前后和服务中断都不会自动猜一组物件',async()=>{
  const ac=new AbortController()
  await assert.rejects(suggestPattern(site,false,'排一排灯笼',async(_,signal)=>{
    assert.equal(signal,ac.signal)
    ac.abort()
    return {model:'late',plan:{assets:['lantern']}}
  },ac.signal),{name:'AbortError'})
  await assert.rejects(suggestPattern(site,false,'摆几盏灯',dry,ac.signal),{name:'AbortError'})
  let calls=0
  await assert.rejects(suggestPattern(site,false,'一排灯',async()=>{
    calls++
    throw Error('模型连接断开')
  }),/模型连接断开/)
  assert.equal(calls,1)
})
