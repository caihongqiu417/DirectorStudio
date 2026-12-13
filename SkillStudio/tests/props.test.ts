import {test} from 'node:test'
import assert from 'node:assert/strict'
import {changes,createSkill,emptyProject,fields,keys,modify,projectSchema,skillSchema,timeline} from '../sdk/document.js'
import {describeChain,literals,modelRequest,resolveProposal} from '../sdk/author.js'

test('旧工程与必填字段不变，新增可选项可单独验证、锁定与比较',()=>{
  const p=emptyProject(),s=createSkill()
  p.skills=[s]
  assert.deepEqual(new Set(keys),new Set(Object.keys(s).filter(k=>k!=='id')))
  assert.deepEqual(projectSchema.parse(p),p)
  assert.equal(fields.prop.group,'action')
  assert.equal(fields.pattern.group,'trail')
  assert.equal(skillSchema.safeParse({...s,prop:'invalid'}).success,false)
  assert.equal(skillSchema.safeParse({...s,pattern:'orbit'}).success,false)
  const q=modify(p,s.id,{prop:'staff',pattern:'sweep'})
  assert.deepEqual(changes(s,q.skills[0]),['prop','pattern'])
  assert.deepEqual(projectSchema.parse(JSON.parse(JSON.stringify(q))),q)
  q.locks=[{id:s.id,part:'action'},{id:s.id,part:'trail'}]
  assert.throws(()=>modify(q,s.id,{prop:'none'}),/人物动作已锁定/)
  assert.throws(()=>modify(q,s.id,{pattern:'flight'}),/飞行路线已锁定/)
  assert.throws(()=>modify(q,s.id,{pattern:undefined}),/飞行路线已锁定/)
})

test('一句话指定道具、动作、近身图形和数量、颜色、持续时间',()=>{
  const base=createSkill(),creating=true
  const request={base,creating,text:'手持月杖横扫展开三道冰蓝色近身光弧，冻结敌人两秒，范围四米'}
  const v=literals(request)
  assert.deepEqual([v.prop,v.action,v.pattern,v.count,v.color],['staff','sweep','sweep',3,'#70deff'])
  assert.deepEqual([v.target,v.path,v.effect,v.duration,v.area],['self','line','freeze',2,4])
  const fan=literals({base,creating,text:'拿羽扇脚下开花展开法阵，减速三秒'})
  assert.deepEqual([fan.prop,fan.pattern,fan.target,fan.area,fan.effect,fan.duration],['fan','field','self',2.6,'slow',3])
  const blade=literals({base,creating,text:'幻光刃横扫放出两颗紫色灵珠，追踪敌人'})
  assert.deepEqual([blade.prop,blade.pattern,blade.action,blade.path,blade.count],['blade',undefined,'sweep','home',2])
  const raw=['prop','pattern','target','path'].map((field,i)=>({field,value:['fan','flight','enemy','orbit'][i]}))
  const {values}=resolveProposal(request,raw,'test')
  assert.deepEqual([values.prop,values.pattern,values.target,values.path,values.area],['staff','sweep','self','line',4])
})

test('放下道具、改控制和切回远程都可独立操作，分组编辑不越界',()=>{
  const base=createSkill()
  Object.assign(base,{prop:'fan',pattern:'field',path:'line',target:'self',area:2.6})
  const edit=(text:string)=>literals({base,creating:false,text})
  assert.deepEqual(edit('放下道具'),{prop:'none'})
  assert.deepEqual(edit('收起羽扇，换成月杖'),{prop:'staff'})
  assert.deepEqual(edit('冻结敌人三秒'),{effect:'freeze',duration:3})
  const flight=edit('放下羽扇换回远程，追踪对手')
  assert.deepEqual([flight.prop,flight.pattern,flight.path,flight.target,flight.area],['none','flight','home','enemy',.9])
  assert.equal(edit('改成折返').pattern,'flight')
  const only={base,creating:false,text:'手持月杖横扫展开近身光弧、冻结敌人',only:'action' as const}
  assert.deepEqual(literals(only),{action:'sweep',prop:'staff'})
  const keys=modelRequest(only).schema.properties.changes.items.properties.field.enum
  assert.ok(keys.includes('prop')&&!keys.includes('pattern'))
  assert.throws(()=>literals({...only,only:'trail',base:createSkill()}),/编辑整招/)
})

test('模型可提出法阵，未明确的新目标不能把法阵移到敌方',()=>{
  const request={base:createSkill(),text:'参考画面设计技能',creating:true}
  const raw=[{field:'prop',value:'羽扇'},{field:'pattern',value:'field'},{field:'target',value:'enemy'},{field:'path',value:'orbit'}]
  const {values}=resolveProposal(request,raw,'test')
  assert.deepEqual([values.prop,values.pattern,values.path,values.target,values.area],['fan','field','line','self',2.6])
  const chain=describeChain('手持月杖横扫展开近身光弧，然后拿羽扇脚下开花展开法阵')!
  assert.deepEqual(chain.map(s=>[s.prop,s.pattern,s.target]),[['staff','sweep','self'],['fan','field','self']])
  assert.equal(chain[0].link?.next,chain[1].id)
})

test('无状态的近身图形也保留末次展开后的完整时长，不叠加旧的环绕飞行',()=>{
  const p=emptyProject()
  for(const pattern of ['sweep','field'] as const){
    for(const duration of [.2,7]){
      const s=createSkill()
      Object.assign(s,{pattern,duration,path:'orbit',target:'self',effect:'none',status:false,count:4,interval:.4})
      const {last,span}=timeline(s,p.actors,p.aim)
      assert.equal(last,s.release+3*s.interval)
      assert.ok(span>=last+1.2&&span>=last+duration+.35)
      assert.ok(span<last+Math.max(1.2,duration)+.46)
    }
  }
})
