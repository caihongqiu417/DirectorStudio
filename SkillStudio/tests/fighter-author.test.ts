import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {createStrike,fighterEdit} from '../sdk/fighter.js'
import {choreograph} from '../sdk/choreography.js'
import {createSkill,emptyProject,modify,projectSchema,pt,skillSchema,type Project} from '../sdk/document.js'
import {buildSequence} from '../sdk/kit.js'
import {createRuntime} from '../sdk/runtime.js'

const rush='突进到对手身边，普攻，接上挑击飞，落地再接强化普攻'
const basic='普攻接重击，再接普攻'
const read=(text:string,p=emptyProject(),id?:string)=>{
  const before=structuredClone(p)
  const draft=fighterEdit(p,text,id)
  assert.ok(draft,text)
  assert.deepEqual(p,before)
  assert.ok(draft.project.skills.some(s=>s.id===draft.selectedId))
  assert.deepEqual(projectSchema.parse(JSON.parse(JSON.stringify(draft.project))),draft.project)
  return draft.project
}
const kinds=(p:Project)=>p.skills.map(s=>s.melee?.kind??p.graph?.behaviors?.[s.id]?.kind)
const edges=(p:Project)=>{
  const ids=p.skills.map(s=>s.id)
  return p.graph!.edges.map(e=>[ids.indexOf(e.from),ids.indexOf(e.to),e.when,e.passive,e.wait])
}
const runtime=await createRuntime(await readFile(new URL('../public/runtime.wasm',import.meta.url)))
const run=(p:Project)=>buildSequence(runtime,p.skills,p.skills[0].id,p.actors,(_s,_start,actors)=>({
  origins:[{...actors[0].pos,y:1}],aim:p.aim,
}),p.graph!.edges,p.graph!.behaviors)

test('五种出手使用同一只手持刃，每一段都留有命中后接招的时窗',()=>{
  for(const kind of ['basic','heavy','rising','empowered','sweep'] as const){
    const s=createStrike(kind)
    assert.deepEqual(skillSchema.parse(s),s)
    assert.deepEqual([s.action,s.pattern,s.prop,s.hand,s.target,s.count,s.effect],['sweep','sweep','blade','right','self',1,'none'])
    assert.equal(s.melee?.kind,kind)
    assert.ok(s.release<=s.melee!.chain&&s.melee!.chain<s.release+s.recovery)
  }
  assert.deepEqual([createStrike('basic').area,createStrike('heavy').area,createStrike('sweep').area],[1.65,1.9,2.55])
  assert.equal(createStrike('basic',0).hand,createStrike('basic',1).hand)
  assert.notEqual(createStrike('basic',0).release,createStrike('basic',1).release)
})

test('空白口令中的普攻与其他动作都是主动连段，保留站位',()=>{
  for(const [text,expect] of [
    [basic,['basic','heavy','basic']],
    ['两下普攻接横扫，最后一下强化普攻',['basic','basic','sweep','empowered']],
    ['先普攻两下，再接重击',['basic','basic','heavy']],
    ['技能后接普攻',['sweep','basic']],
    ['技能衔接普攻',['sweep','basic']],
    ['普攻接技能再接普攻',['basic','sweep','basic']],
    ['普攻穿插技能',['basic','sweep','basic']],
    ['先平A，再上挑，接一次强化普通攻击',['basic','rising','empowered']],
  ] as const){
    const p=read(text)
    assert.deepEqual(kinds(p),expect)
    assert.deepEqual(p.actors,emptyProject().actors)
    assert.deepEqual(edges(p),expect.slice(1).map((_,i)=>[i,i+1,'finish',false,0]))
    assert.ok(run(p).casts.every(c=>!c.passive))
  }
})

test('职业仅是描述上下文，省略动作时给出提示，不默认生成任何连段',()=>{
  const p=emptyProject()
  for(const text of ['战士','近战','给我一套近战技能','战士连招','帮我设计一个近战战士的技能组合','法师的连击']){
    assert.throws(()=>fighterEdit(p,text),/描述.*具体动作/,text)
    assert.equal(p.skills.length,0)
  }
  for(const text of ['横扫','战士横扫','近战技能：横扫','法师，横扫']){
    assert.deepEqual(kinds(read(text)),['sweep'])
  }
  assert.equal(fighterEdit(p,'战士技能，放出三只冰蝶'),undefined)
})

test('穿身和回到起点独立编排，使用相同突进组件并保留不同移动意图',()=>{
  const texts=[
    ['穿身','through',6.8],['穿过对手','through',6.8],['绕到对方身后','through',6.8],
    ['穿过敌人最多四米','through',4],['回到起点','return',8],['回到原地','return',8],['返回原位上限五米','return',5]
  ] as const
  for(const [text,travel,distance] of texts){
    const p=read(text)
    assert.deepEqual(kinds(p),['dash'])
    assert.deepEqual(p.graph!.behaviors![p.skills[0].id],{kind:'dash',travel,distance,height:0,duration:.35})
    assert.equal(p.skills[0].name,travel==='through'?'穿身':'回到起点')
    const chain=read('普攻接横扫')
    const added=read('在第1段后插入'+text,chain)
    assert.deepEqual(added.skills.slice(0,2),chain.skills)
    assert.deepEqual(edges(added),[[0,2,'finish',false,0],[2,1,'finish',false,0]])
    assert.deepEqual(added.graph!.behaviors![added.skills[2].id],p.graph!.behaviors![p.skills[0].id])
  }
  assert.throws(()=>fighterEdit(emptyProject(),'穿身0米'),/距离/)
  assert.throws(()=>fighterEdit(emptyProject(),'回到原地25米'),/距离/)
})

test('穿过对手、普攻、重击、回到原地可一次编排或逐段追加',()=>{
  const p=read('穿过对手，普攻，重击，回到原地')
  assert.deepEqual(kinds(p),['dash','basic','heavy','dash'])
  assert.deepEqual(edges(p),[[0,1,'finish',false,0],[1,2,'finish',false,0],[2,3,'finish',false,0]])
  let q=read('绕到对方身后')
  for(const text of ['接普攻','接重击','再接回到起点'])q=read(text,q,q.skills.at(-1)!.id)
  assert.deepEqual(kinds(q),kinds(p))
  assert.deepEqual(edges(q),edges(p))
  assert.deepEqual(Object.values(q.graph!.behaviors!),Object.values(p.graph!.behaviors!))
  for(const [text,expected] of [
    ['突进接横扫',['dash','sweep']],['重击接横扫',['heavy','sweep']],['上挑击飞',['rising','launch']],
    ['穿身接上挑击飞，落地后回到原地',['dash','rising','launch','dash']]
  ] as const){
    const single=read(text)
    assert.deepEqual(kinds(single),expected)
    const start=read('普攻')
    const appended=read('再接'+text,start,start.skills[0].id)
    assert.deepEqual(kinds(appended),['basic',...expected])
    assert.deepEqual(edges(appended)[0],[0,1,'finish',false,0])
    if(text==='突进接横扫')
      assert.deepEqual(single.graph!.behaviors![single.skills[0].id],{kind:'dash',distance:5,height:0,duration:.4})
  }
})

test('突进后上挑并接强化普攻，击飞只挂在命中分支，下一招等到落地',()=>{
  const p=read(rush)
  assert.deepEqual(kinds(p),['dash','basic','rising','launch','empowered'])
  assert.deepEqual(edges(p),[[0,1,'finish',false,0],[1,2,'finish',false,0],[2,3,'contact',true,0],[3,4,'finish',false,.02]])
  assert.deepEqual(p.actors,emptyProject().actors)
  const dash=p.graph!.behaviors![p.skills[0].id]
  assert.ok(dash.kind==='dash'&&dash.distance>=4)
  const launch=p.graph!.behaviors![p.skills[3].id],up=p.skills[2]
  const live=run(p)
  const [approach,first,rise,air,final]=live.casts
  assert.equal(first.start,approach.start+dash.duration)
  assert.equal(rise.start,first.start+first.skill.melee!.chain)
  assert.equal(air.start,rise.start+rise.skill.release)
  assert.equal(final.start,air.start+launch.duration+.02)
  assert.ok([first,rise,final].every(c=>c.contacts.some(q=>q.target===2)))
  const fast=read('第3段加快',p)
  const q=fast.skills[2]
  assert.ok(q.release<up.release)
  const quick=run(fast).casts
  assert.equal(quick[4].start,quick[3].start+launch.duration+.02)
  assert.deepEqual(fast.graph,p.graph)
})

test('改变击飞时长自动推移强化普攻，旧作品的自定等待不会被改写',()=>{
  const p=read(rush),launch=p.skills[3].id
  for(const duration of [.32,1.25]){
    const edited=choreograph(p,'持续'+duration+'秒',launch)!.project
    assert.equal(edited.graph!.behaviors![launch].duration,duration)
    assert.deepEqual(edited.graph!.edges,p.graph!.edges)
    const [,,,air,strong]=run(edited).casts
    assert.equal(strong.start,air.start+duration+.02)
    assert.equal(run(edited).sample(strong.start).motion[1].pos.y,0)
  }
  const old=structuredClone(p)
  const manual=old.graph!.edges[3]
  manual.from=old.skills[2].id
  manual.wait=.93
  const faster=read('第三段加快',old)
  assert.deepEqual(faster.graph,old.graph)
  const [,,rise,,last]=run(faster).casts
  assert.equal(last.start,rise.start+rise.skill.melee!.chain+manual.wait)
})

test('分轮输入相同连段，从上挑或击飞分支都能接回原来的主线',()=>{
  const a=read('突进到对手身边接普攻')
  const b=read('接上挑击飞',a,a.skills[1].id)
  const whole=read(rush)
  for(const id of [b.skills[2].id,b.skills[3].id]){
    const c=read('等对手落地后再接强化普攻',b,id)
    assert.deepEqual(edges(c),edges(whole))
    assert.deepEqual(kinds(c),kinds(whole))
    assert.deepEqual(run(c).casts.map(v=>v.start),run(whole).casts.map(v=>v.start))
  }
  const d=read('在第2段后插入一次普攻',a)
  assert.deepEqual(kinds(d),['dash','basic','basic'])
  assert.notEqual(d.skills[1].release,d.skills[2].release)
})

test('实际采样校验同一连段能命中也能挥空，落空没有击飞',()=>{
  const far=read('普攻接上挑击飞，落地再接强化普攻')
  const miss=run(far)
  assert.deepEqual(miss.casts.map(c=>c.skill.melee?.kind),['basic','rising'])
  assert.ok(miss.casts.every(c=>!c.behavior&&!c.contacts.some(k=>k.target>0)))
  const ordinary=read('普攻接上挑击飞，再接强化普攻')
  assert.deepEqual(edges(ordinary).at(-1),[1,3,'finish',false,0])
  assert.deepEqual(run(ordinary).casts.map(c=>c.skill.melee?.kind),['basic','rising','empowered'])
  const near=structuredClone(far)
  near.actors[1].pos=pt(near.actors[0].pos.x+1.4,0)
  const hit=run(near)
  assert.equal(hit.casts.length,4)
  const [basic,rising,launch,strong]=hit.casts
  assert.deepEqual(launch.targets,[2])
  assert.equal(launch.start,rising.start+rising.skill.release)
  assert.ok(strong.start>=launch.start+launch.behavior!.duration)
  assert.equal(hit.sample(strong.start).motion[1].pos.y,0)
  assert.ok(hit.sample(launch.start+launch.behavior!.duration*.5).motion[1].pos.y>1)
  assert.ok([basic,rising,strong].every(c=>!c.passive&&c.contacts.some(k=>k.target===2)))
})

test('已有技能后补普攻，插入中段保留旧连线及其它分支',()=>{
  const source=createSkill('旧法术'),end=createSkill('尾声')
  const p={...emptyProject(),skills:[source]}
  const added=read('技能后接普攻',p,source.id)
  assert.deepEqual(added.skills[0],source)
  assert.deepEqual(edges(added),[[0,1,'finish',false,0]])
  const linked=read('技能衔接普攻',p,source.id)
  assert.deepEqual(linked.skills[0],source)
  assert.deepEqual(edges(linked),edges(added))
  const old:Project={...p,skills:[source,end],graph:{edges:[
    {from:source.id,to:end.id,when:'finish',passive:false,wait:.15},
  ],positions:{[source.id]:{x:50,y:20}}}}
  const inserted=read('在这个技能后面补一下普攻',old,source.id)
  assert.deepEqual(edges(inserted),[[0,2,'finish',false,.15],[2,1,'finish',false,0]])
  assert.deepEqual(inserted.graph?.positions,old.graph?.positions)
  assert.deepEqual(inserted.skills.slice(0,2),old.skills)
  const upper=read('上挑击飞')
  const tail=read('再接普攻',upper,upper.skills[0].id)
  assert.deepEqual(edges(tail),[[0,1,'contact',true,0],[0,2,'finish',false,0]])
})

test('按段和按第几下调快、强化、修改半径，沿用对象编号与手调值',()=>{
  const p=read(rush),id=p.skills[1].id
  const first=read('把第二段范围改成两米',p,p.skills[4].id)
  assert.deepEqual(first,{...p,skills:p.skills.map(s=>s.id===id?{...s,area:2}:s)})
  const custom=modify(first,id,{color:'#18abcf',name:'自定义名字'})
  const fast=read('第一下出手快一点',custom)
  assert.ok(fast.skills[1].release<custom.skills[1].release)
  assert.ok(fast.skills[1].melee!.chain>=fast.skills[1].release)
  const strong=read('把第2段改成强化普攻',fast)
  const s=strong.skills[1]
  assert.equal(s.melee?.kind,'empowered')
  assert.deepEqual([s.id,s.name,s.area,s.release,s.melee?.chain,s.color],[id,'自定义名字',2,fast.skills[1].release,fast.skills[1].melee!.chain,'#18abcf'])
  assert.deepEqual(strong.skills.filter(s=>s.id!==id),p.skills.filter(s=>s.id!==id))
  assert.deepEqual(strong.graph,p.graph)
  const short=read('范围再小一点',strong,id)
  assert.ok(short.skills[1].area<2)
  assert.equal(short.skills[1].release,s.release)
})

test('不吞掉普通造型、特效、行为或蓄力口令，不绕过编辑锁和图限制',()=>{
  for(const text of ['手持月杖横扫，挥出一道金色近身光弧','先突进三米，横扫后加盾','我想要一个重击蓄力的技能，蓄力的时候显示技能范围，蓄力完击飞一点范围内其他英雄。','转圈时候剑更大点','不要普攻','普攻时飞出三只冰蝶','技能','第三段加快']){
    assert.equal(fighterEdit(emptyProject(),text),undefined,text)
  }
  const p=read(basic),id=p.skills[0].id
  for(const [part,text] of [['action','第一下加快'],['action','第一下改强化'],['casting','技能后接普攻'],['impact','范围改成2米']] as const){
    assert.throws(()=>fighterEdit({...p,locks:[{id,part}]},text,id),/锁定/)
  }
  assert.throws(()=>fighterEdit(p,'再接16下普攻',id),/16/)
  assert.throws(()=>fighterEdit(p,'第1段范围改为9米'),/8/)
})
