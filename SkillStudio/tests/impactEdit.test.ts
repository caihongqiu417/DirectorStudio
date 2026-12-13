import assert from 'node:assert/strict'
import test from 'node:test'
import {readFile} from 'node:fs/promises'
import {createSkill,emptyProject,modify,projectSchema,pt,type Project} from '../sdk/document.js'
import {fighterEdit} from '../sdk/fighter.js'
import {impactEdit,splitImpact} from '../sdk/impactEdit.js'
import {bindSlot,composeSlots} from '../sdk/loadout.js'
import {createRuntime} from '../sdk/runtime.js'
import {buildSequence} from '../sdk/kit.js'
import {exportPack,readPack} from '../sdk/pack.js'

const wasm=await readFile(new URL('../public/runtime.wasm',import.meta.url))
const runtime=await createRuntime(wasm)
const full='这一套动作幅度再大点，打得更重，特效改成黑紫色'
const strong={amplitude:1.2,weight:1.2,shade:'ink'}
function example(){
  const p=fighterEdit(emptyProject(),'突进到对手身边，普攻，接上挑击飞，落地再接强化普攻')!.project
  const [dash,basic,rising,launch,end]=p.skills
  const far=createSkill('远程光束')
  p.skills.push(far)
  basic.color='#438cff';basic.accent='#f29eec'
  basic.look={charge:'#61c5ee',trail:'#ffff00',impact:'#ee00cc',burst:'bloom'}
  return {p,dash,basic,rising,launch,end,far}
}
function read(p:Project,text:string,id?:string){
  const before=structuredClone(p)
  const result=impactEdit(p,text,id)
  assert.ok(result,text)
  assert.deepEqual(p,before)
  assert.deepEqual(projectSchema.parse(JSON.parse(JSON.stringify(result.project))),result.project)
  const withoutExpression=(q:Project)=>({...q,skills:q.skills.map(({expression,...s})=>s)})
  assert.deepEqual(withoutExpression(result.project),withoutExpression(before))
  return result
}

test('单段分轮追改只碰指定维度，恢复亮色保留原有主色、辅色和分层色',()=>{
  const {p,basic}=example()
  const first=read(p,'普攻挥得再开一点',basic.id)
  assert.equal(first.selectedId,basic.id)
  assert.deepEqual(first.project.skills[1].expression,{weight:1,amplitude:1.2,shade:'light'})
  const second=read(first.project,'这下再狠点',basic.id)
  assert.deepEqual(second.project.skills[1].expression,{...strong,shade:'light'})
  const dark=read(second.project,'这一下改成墨黑色特效',basic.id)
  assert.deepEqual(dark.project.skills[1].expression,strong)
  assert.equal(dark.project.skills.filter(s=>s.expression).length,1)
  const light=read(dark.project,'恢复亮色',basic.id)
  assert.deepEqual(light.project,second.project)
  const softer=read(light.project,'动作幅度再小点，打得轻一点',basic.id)
  assert.deepEqual(softer.project.skills[1].expression,{amplitude:1,weight:1,shade:'light'})
})

test('整串只改同树表演，所有招包含独立远程入口，均跳过纯位移和击飞行为',()=>{
  const {p,dash,basic,rising,far}=example()
  const direct=read(p,full,rising.id)
  assert.equal(direct.selectedId,rising.id)
  assert.deepEqual(direct.project.skills.map(s=>s.expression),[undefined,strong,strong,undefined,strong,undefined])
  const wide=read(p,'这一套动作幅度再大点',dash.id)
  const hard=read(wide.project,'这一套打得更重',basic.id)
  const ink=read(hard.project,'这一套特效改成黑紫色',rising.id)
  assert.deepEqual(ink.project,direct.project)
  const all=read(p,'所有招都用深色特效',far.id)
  assert.deepEqual(all.project.skills.map(s=>s.expression?.shade),[undefined,'ink','ink',undefined,'ink','ink'])
  const again=read(all.project,'全部技能都恢复亮色')
  assert.deepEqual(again.project.skills.map(s=>s.expression?.shade),[undefined,'light','light',undefined,'light','light'])
  assert.throws(()=>impactEdit(p,'整串打得更重'),/选中/)
})

test('任意动作可换绑普攻，另存组合后从默认试放入口追改独立副本',async()=>{
  const {p,basic,far}=example()
  const bound=bindSlot(bindSlot(p,far.id,'basic'),basic.id,'skill')
  const edit=read(bound,'普攻挥得再开一点')
  assert.equal(edit.selectedId,far.id)
  assert.equal(edit.project.skills.at(-1)?.expression?.amplitude,1.2)
  assert.equal(read(bound,'技能打得再重一点').selectedId,basic.id)
  const combo=composeSlots(bound,bound.slots!.map(s=>s.id))
  const reopened=(await readPack(await exportPack(combo,wasm),wasm)).project
  const after=read(reopened,'整串打得更重')
  assert.equal(after.selectedId,reopened.previewEntry)
  assert.deepEqual(after.project.skills.slice(0,p.skills.length),p.skills)
  assert.ok(after.project.skills.slice(p.skills.length).every(s=>!reopened.graph?.behaviors?.[s.id]?s.expression?.weight===1.2:!s.expression))
  const copiedFar=read(reopened,'普攻改成墨色',reopened.previewEntry)
  assert.equal(copiedFar.selectedId,reopened.previewEntry)
  assert.deepEqual(copiedFar.project.skills.slice(0,p.skills.length),p.skills)
  const duplicate=reopened.skills[p.skills.length+1]
  const picked=read(reopened,'普攻挥得再开一点',duplicate.id)
  assert.equal(picked.selectedId,duplicate.id)
  assert.deepEqual(picked.project.skills.slice(0,p.skills.length),p.skills)
})

test('明确的动作编号与数值，重复调整不越过 0.4 到 1.8 倍限度',()=>{
  const {p,basic,rising}=example()
  const explicit=read(p,'把第三段力度改成1.7倍，挥动幅度调到0.5倍',basic.id)
  assert.equal(explicit.selectedId,rising.id)
  assert.deepEqual(explicit.project.skills[2].expression,{amplitude:.5,weight:1.7,shade:'light'})
  const limit=read(explicit.project,'第二下动作幅度小一点，力度再大点')
  assert.deepEqual(limit.project.skills[2].expression,{amplitude:.4,weight:1.8,shade:'light'})
  const reset=read(limit.project,'恢复默认力度，恢复动作幅度',rising.id)
  assert.deepEqual(reset.project.skills[2].expression,{amplitude:1,weight:1,shade:'light'})
  assert.throws(()=>impactEdit(p,'力度2.4倍',basic.id),/1.8/)
  assert.throws(()=>impactEdit(p,'第0段挥得再开一点'),/找不到/)
})

test('动作锁和主体造型锁按修改维度检查，整串中途有锁整份候选都不落盘',()=>{
  const {p,basic,end}=example()
  const lock=(part:'body'|'action'):Project=>({...p,locks:[{id:end.id,part}]})
  const action=lock('action'),before=structuredClone(action)
  assert.throws(()=>impactEdit(action,full,basic.id),/锁定/)
  assert.deepEqual(action,before)
  assert.throws(()=>impactEdit(lock('body'),'全部技能都用深色特效'),/锁定/)
  assert.equal(read(action,'深色特效',end.id).project.skills[4].expression?.shade,'ink')
  assert.equal(read(lock('body'),'这下再狠点',end.id).project.skills[4].expression?.weight,1.2)
})

test('创建口令只剥离表现修饰，核心仍能生成原动作序列，应用时不改原技能',()=>{
  const base='两下普攻接横扫，最后一下强化普攻'
  const words=base+'，动作幅度大一点，打得更重，特效用黑紫色'
  assert.equal(impactEdit(emptyProject(),words),undefined)
  const {p,basic}=example()
  assert.equal(impactEdit(p,words,basic.id),undefined)
  const split=splitImpact(words)!
  assert.equal(split.text,base)
  const created=fighterEdit(emptyProject(),split.text)!.project
  const before=structuredClone(created)
  const enhanced=created.skills.map(split.apply)
  assert.deepEqual(created,before)
  assert.deepEqual(enhanced.map(s=>s.melee?.kind),['basic','basic','sweep','empowered'])
  assert.ok(enhanced.every(s=>s.expression?.shade==='ink'))
  assert.deepEqual(enhanced[0],{...before.skills[0],expression:strong})
  const prefix=splitImpact('我想要一个挥得很开的墨黑色普攻')!
  assert.equal(prefix.text,'我想要一个普攻')
  const custom=modify(p,basic.id,{expression:{amplitude:.75,weight:1.6,shade:'light'}})
  assert.deepEqual(prefix.apply(custom.skills[1]).expression,{amplitude:.95,weight:1.6,shade:'ink'})
})

test('不抢占重击、速度、武器、范围、穿越、角色配置、灯光或普通造型口令',()=>{
  const {p,basic}=example()
  for(const text of ['普攻接重击，再接普攻','普攻后接穿身','技能设置成三只冰蝶','这个击飞太多了',
    '转圈时剑更大点','普攻范围再大一点','打得更快一点','这一套加速','蓄力时间太长了','把场景切到深色','不要改力度']){
    assert.equal(splitImpact(text),undefined,text)
    assert.equal(impactEdit(p,text,basic.id),undefined,text)
  }
  assert.equal(impactEdit(p,'做一个深色特效的普攻',basic.id),undefined)
  assert.equal(impactEdit(p,'普攻接重击，力度更大',basic.id),undefined)
})

test('实际运行时的动作时序、命中、落空与行为位移保持不变',()=>{
  const {p,dash}=example()
  for(const distance of [1.5,18]){
    const work=structuredClone(p)
    for(const a of work.actors.slice(1))a.pos=pt(distance,0)
    const run=(q:Project)=>{
      const sequence=buildSequence(runtime,q.skills,dash.id,q.actors,(_s,_t,actors)=>({
        origins:[{...actors[0].pos,y:1}],aim:q.aim,
      }),q.graph!.edges,q.graph!.behaviors)
      return {casts:sequence.casts.map(c=>[c.skill.id,c.start,c.contacts,c.targets]),motion:sequence.sample(1.5).motion}
    }
    const before=run(work)
    assert.equal(before.casts.length,distance===18?3:5)
    assert.deepEqual(run(read(work,full,dash.id).project),before)
  }
})
