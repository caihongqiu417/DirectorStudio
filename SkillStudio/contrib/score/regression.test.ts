import {readFileSync,readdirSync} from 'node:fs'
import assert from 'node:assert/strict'
import test from 'node:test'
import {createRuntime} from '../../sdk/runtime.js'
import {createSkill,emptyProject,projectSchema,pt} from '../../sdk/document.js'
import {compileScore,describePorts,fromProject,MAX_FRAME,type Score,type ScoreNode,type ScoreOptions} from './index.js'
import {edit,extend,keys} from './example.js'

const wasm=await createRuntime(readFileSync(new URL('../../public/runtime.wasm',import.meta.url)))
const cue=(id:string,frames=0):ScoreNode=>({id,op:'cue',name:id,channel:'vfx',frames})
const graph=(nodes:ScoreNode[],edges:string[]):Score=>({version:1,entry:nodes[0].id,fps:30,nodes,
  edges:edges.map(e=>{const [from,port,to]=e.split(' ');return {from,port,to}})})
function good(g:Score,opts:ScoreOptions={}){
  const take=compileScore(g,opts)
  assert.ok(take.ok,JSON.stringify(take.diagnostics))
  return take
}
function bad(g:unknown,code:string,opts:unknown={}){
  const take=compileScore(g,opts)
  assert.ok(!take.ok&&take.diagnostics.some(d=>d.code===code),JSON.stringify(take.diagnostics))
  assert.equal(take.events.length,0)
  assert.deepEqual(take.sample(0).active,[])
}
const actors=[{id:71,team:4,pos:pt(0,0)},{id:60,team:5,pos:pt(2,0)}]
const Q={kind:'key',name:'Q'} as const
test('序列等并行汇合，重复可以重叠，共用子图每轮独立返回',()=>{
  const g=graph([{id:'a',op:'sequence'},{id:'p',op:'parallel'},{id:'r',op:'repeat',count:3,interval:2},
    {id:'call',op:'subgraph',entry:'shared'},cue('shared',5),cue('slow',8),cue('next')],
    ['a step p','p branch slow','p branch r','r each call','a step next'])
  const t=good(g)
  assert.deepEqual(t.events.map(e=>e.frame),[0,0,2,4,9])
  assert.equal(t.sample(4).active.length,4)
  assert.equal(t.end,9)
  assert.equal(t.between(8,9)[0].node,'next')
  assert.equal(t.between(9,0).length,0)
  assert.throws(()=>t.sample(.5))
})
test('同帧消息不受并行支路先后影响，按值走自定义口',()=>{
  for(const reverse of [true,false]){
    const list=['p branch say','p branch w']
    const g=graph([{id:'p',op:'parallel'},{id:'say',op:'message',name:'ok',value:'go',subject:60},
      {id:'w',op:'wait',kind:'message',name:'ok',frames:10,routes:[{port:'accept',value:'go',label:'放行'}]},
      cue('yes'),cue('no')],[...reverse?list.reverse():list,'w accept yes','w timeout no'])
    assert.ok(describePorts(g.nodes[2]).some(p=>p.label==='放行'))
    const t=good(g,{actors})
    assert.deepEqual(t.events.map(e=>[e.node,e.target]),[['say',60],['yes',60]])
    assert.equal(t.end,0)
  }
})
test('窗口左闭右开，一次输入不穿过连续两扇门',()=>{
  const g=graph([{id:'w',op:'wait',...Q,frames:3},{id:'x',op:'wait',...Q,frames:3},
    cue('yes'),cue('late')],['w hit x','x hit yes','w timeout late','x timeout late'])
  for(const [at,node,when] of [[[0],'late',3],[[2,4],'yes',4],[[2,5],'late',5],[[3,4],'late',3],[[0,0],'yes',0]] as const){
    const t=good(g,{inputs:at.map(frame=>({...Q,frame}))})
    assert.deepEqual(t.events.map(e=>[e.node,e.frame]),[[node,when]])
  }
})
test('中断只关闭当前子树，取消其等待和延时，同层不受影响',()=>{
  const g=graph([{id:'p',op:'parallel'},{id:'i',op:'interrupt',...Q},cue('a',9),cue('b',15),
    {id:'wait',op:'wait',kind:'key',name:'K',frames:23},cue('old'),cue('new',1),cue('done')],
    ['p branch i','p branch b','i body a','i body wait','a done old','wait hit old','i interrupted new','i done done'])
  const t=good(g,{inputs:[{...Q,frame:4},{kind:'key',name:'K',frame:5}]})
  assert.deepEqual(t.events.map(e=>e.node),['b','a','i','new','done'])
  assert.equal(t.end,15)
  assert.deepEqual(t.sample(4).active.map(e=>e.node),['b','new'])
  assert.ok(!t.events.some(e=>e.node==='old'))
  assert.equal(good(g).end,23)
})
test('印记按目标隔离，过期与消费均不会复用',()=>{
  const g=graph([{id:'p',op:'sequence'},{id:'tag',op:'mark',subject:60,name:'雨',frames:5},
    {id:'d',op:'delay',frames:4},{id:'pop',op:'detonate',subject:60,name:'雨',min:2},
    {id:'other',op:'if',name:'雨',subject:'caster'},cue('pass'),cue('miss')],
    ['p step tag','p step other','other yes pass','p step d','p step tag','p step pop','p step pop','pop no miss'])
  const t=good(g,{actors})
  assert.deepEqual(t.events.map(e=>e.node),['tag','tag','pop','miss'])
  assert.equal(t.sample(4).active.length,0)
  Object.assign(g.nodes[2],{frames:5})
  assert.deepEqual(good(g,{actors}).events.map(e=>e.node),['tag','tag','miss','miss'])
})
test('移动范围按脚底进入、驻留、离开，终帧仍在内也要离开',()=>{
  const g=graph([{id:'field',op:'zone',name:'a',center:'caster',radius:1,every:2,frames:9,include:'opponents'},
    cue('spark')],['field enter spark'])
  const t=good(g,{actors,tracks:[{id:60,keys:[{frame:0,pos:pt(2,0)},{frame:4,pos:pt(0,0)},
    {frame:6,pos:pt(-2,0)},{frame:8,pos:pt(0,0)}]}]})
  assert.deepEqual(t.events.filter(e=>e.kind).map(e=>[e.frame,e.kind,e.target]),
    [[2,'enter',60],[2,'tick',60],[4,'tick',60],[6,'leave',60],[7,'enter',60],[8,'tick',60],[9,'leave',60]])
  assert.deepEqual(t.events.filter(e=>e.node==='spark').map(e=>e.point?.x),[1,-1])
})
test('召回截断去程并保留原时长，禁止迟到的到达事件',()=>{
  const g=graph([{id:'all',op:'parallel'},{id:'f',op:'cue',channel:'trajectory',name:'A',frames:20},
    {id:'r',op:'recall',name:'A',frames:4},{id:'wait',op:'delay',frames:3},cue('wrong'),cue('back'),cue('stop')],
    ['all branch f','all branch wait','wait done r','f arrived wrong','r found back','f recalled stop'])
  const t=good(g)
  assert.deepEqual(t.events.map(e=>[e.node,e.frame,e.until]),[['f',0,3],['r',3,7],['stop',3,3],['back',7,7]])
  assert.equal(t.events[1].ref,0)
  assert.equal(t.events[0].plannedUntil,20)
  assert.equal(t.end,7)
})
test('不接受脚本、无穷数、无效引用、重名、错误参数与倒序轨道',()=>{
  bad(graph([cue('a')],['a done unknown']),'reference')
  bad(graph([cue('a')],['a unknown a']),'port')
  bad(graph([cue('a'),cue('a')],[]),'duplicate')
  bad(graph([{id:'a',op:'subgraph',entry:'a'}],[]),'cycle')
  bad(graph([{id:'a',op:'subgraph',entry:'x'}],[]),'subgraph')
  bad(graph([cue('a',Infinity)],[]),'schema')
  bad({...graph([cue('a')],[]),nodes:[{...cue('a'),script:'throw Error()'}]},'schema')
  bad(graph([{id:'a',op:'cue',name:'x',channel:'audio',frames:1,params:{v:3},
    pins:[{key:'v',label:'音量',type:'number',max:1}]}],[]),'param')
  bad(graph([{id:'w',op:'wait',...Q,frames:2,routes:[{port:'done',label:'重复',value:1}]}],[]),'duplicatePort')
  bad(graph([cue('a')],[]),'track',{actors,tracks:[{id:71,keys:[{frame:1,pos:pt(0,0)},{frame:0,pos:pt(1,0)}]}]})
  assert.equal(good(graph([cue('__proto__'),cue('constructor')],['__proto__ done constructor'])).events.length,2)
})
test('执行和时间上限失败不返回残片',()=>{
  const r=(id:string):ScoreNode=>({op:'repeat',count:128,interval:0,id})
  bad(graph([r('a'),r('b'),r('c'),cue('x')],['a each b','b each c','c each x']),'budget')
  bad(graph([cue('a',MAX_FRAME),cue('b',1)],['a done b']),'horizon')
})
test('WASM 真实编辑，窗口前后对照，换位、打断和落空',()=>{
  const {project,moved}=edit()
  const run=(p:typeof project,window:number,x=false)=>{
    const original=JSON.stringify(p)
    const {score,options}=fromProject(p,wasm)
    options.inputs!.push(...keys)
    if(x)options.inputs!.push({kind:'key',name:'X',frame:45})
    const t=good(extend(score,window),options)
    assert.equal(JSON.stringify(p),original)
    return t.events
  }
  assert.ok(run(project,12).some(e=>e.node==='expired'))
  for(const p of [project,moved]){
    const events=run(p,34)
    assert.deepEqual(events.filter(e=>e.node==='ripple').map(e=>e.frame),[56,60,64])
    assert.ok(events.some(e=>e.node==='catch'&&e.target===1&&e.frame===71))
    assert.ok(!run(p,34,true).some(e=>e.node==='pull'))
  }
  const immune=structuredClone(project)
  immune.actors[1].immune=true
  assert.ok(!run(immune,34).some(e=>e.node==='field'))
})
test('旧 link、空 graph 和手工 graph 区分，保留被动时刻',()=>{
  const p=emptyProject(),a=createSkill('起','a'),b=createSkill('接','b')
  assert.equal(good(fromProject(p,wasm).score).events.length,0)
  a.link={next:'b',when:'release',passive:true,wait:.1}
  p.skills=[a,b]
  const take=()=>{const {score,options}=fromProject(p,wasm);return good(score,options)}
  const fire=()=>take().events.find(e=>e.params?.skill==='b'&&e.params?.part==='path')
  assert.equal(fire()?.frame,51)
  assert.ok(!take().events.some(e=>e.params?.skill==='b'&&e.channel==='action'))
  p.graph={edges:[],positions:{}}
  assert.equal(fire(),undefined)
  p.graph.edges.push({from:'a',to:'b',when:'finish',wait:0,passive:false})
  assert.equal(fire()?.frame,86)
})
test('逐个重开仓库工程，核对实际轨迹和碰撞，倒拖与顺播一致',()=>{
  const folder=new URL('../../examples/',import.meta.url)
  const files=readdirSync(folder).filter(f=>f.endsWith('.skillproject'))
  assert.ok(files.length>=7)
  let count=0
  for(const file of files){
    const p=projectSchema.parse(JSON.parse(readFileSync(new URL(file,folder),'utf8')))
    const {score,options,sequence}=fromProject(p,wasm)
    const t=good(score,options)
    assert.equal(t.events.filter(e=>e.channel==='trajectory').length,sequence!.casts.length)
    const contacts=sequence!.casts.flatMap(c=>c.contacts.filter(e=>e.target>0&&!e.immune))
    assert.equal(options.inputs!.filter(e=>e.kind==='collision').length,contacts.length)
    for(let f=t.end;f>=0;f--){
      const s=t.sample(f)
      assert.deepEqual(s.active,t.events.filter(e=>e.frame<=f&&f<e.until))
      assert.deepEqual(s.events,t.events.filter(e=>e.frame===f))
      count++
    }
  }
  console.log({files:files.length,count})
})
test('现有 graph.behaviors 位移、等待、护盾按真实行为展开',()=>{
  const p=emptyProject()
  p.skills=['go','pause','cover'].map(id=>createSkill(id,id))
  p.graph={positions:{},edges:[{from:'go',to:'pause',when:'finish',wait:0,passive:true},
    {from:'pause',to:'cover',when:'finish',wait:0,passive:true}],
    behaviors:{go:{kind:'dash',distance:1,height:0,duration:.4},pause:{kind:'delay',duration:.2},
      cover:{kind:'shield',duration:1}}}
  const {score,options}=fromProject(p,wasm)
  assert.deepEqual(good(score,options).events.map(e=>[e.name,e.frame,e.until]),[['dash',0,12],['shield',18,48]])
})

import {captureMotion} from './index.js'
import {readings} from './readings.js'
test('状态及位移按 SDK 走位帧缓存，范围在落点重新判定',()=>{
  const p=emptyProject()
  p.skills=[createSkill('位移','move')]
  p.graph={positions:{},edges:[],behaviors:{move:{kind:'dash',distance:2,height:0,duration:1}}}
  const {options,sequence}=fromProject(p,wasm)
  const tracks=captureMotion(sequence!,p.fps,40)
  assert.deepEqual(tracks[0].keys[11].pos,sequence!.sample(11/p.fps).motion[0].pos)
  const t=good(graph([{id:'z',op:'zone',name:'离开',frames:40,center:p.actors[0].pos,radius:1}],[]),{...options,tracks})
  const out=t.events.find(e=>e.kind==='leave')
  assert.ok(out&&out.frame>0&&out.frame<=30)
})
test('对照排演的真实站位落空、动作主拍、打断和收尾相互独立',()=>{
  for(const {name,project,inputs} of readings()){
    const {score,options}=fromProject(project,wasm)
    options.inputs!.push(...inputs)
    const t=good(extend(score,46),options)
    assert.equal(t.events.find(e=>e.channel==='trajectory')?.frame,name.startsWith('hold')?30:15)
    const miss=name.endsWith('miss')
    assert.equal(t.events.some(e=>e.node==='field'),!miss)
    assert.equal(t.events.some(e=>e.node==='pull'),!miss&&name!=='cut')
    assert.equal(t.events.some(e=>e.node==='close'),name==='cut')
    if(miss)assert.ok(options.inputs!.some(e=>e.kind==='miss'))
  }
})
test('蓄力时显示范围，蓄满才看谁还在圈里。调低高度不动圈和节奏，再缩短蓄力重新取人',()=>{
  const g:Score=JSON.parse(readFileSync(new URL('sample/charge.score.json',import.meta.url),'utf8'))
  const opts=JSON.parse(readFileSync(new URL('sample/charge.inputs.json',import.meta.url),'utf8'))
  const t=good(g,opts)
  assert.deepEqual(t.sample(23).active.map(e=>e.node),['body','preview'])
  assert.deepEqual(t.sample(24).active.filter(e=>e.node==='rise').map(e=>e.target),[91,4])
  const low=structuredClone(g)
  const rise=low.nodes.find(n=>n.id==='rise')
  assert.ok(rise?.op==='cue')
  rise.params!.height=.18
  const second=good(low,opts)
  assert.deepEqual(second.events.map(e=>e.node==='rise'?{...e,params:{height:.35,distance:0}}:e),t.events)
  for(const n of low.nodes)if(n.op==='cue'&&['body','preview'].includes(n.id))n.frames=15
  const third=good(low,opts)
  assert.deepEqual(third.sample(15).active.filter(e=>e.node==='rise').map(e=>[e.target,e.params?.height]),[[3,.18],[4,.18]])
})
