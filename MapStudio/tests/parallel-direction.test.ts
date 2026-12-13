import {test} from 'node:test'
import assert from 'node:assert/strict'
import {blank,compile,interpret,readWorld,Session,task,type Action} from '../sdk/index.js'

type Axis=Extract<Action,{action:'parallel'}>['axis']
const context={selection:{ids:[]},scope:'parallel' as const,siteRoads:true}

function draft(axis:Axis,span=90,count=3,width=4,spacing?:number){
  const w=blank()
  const session=new Session({...w,terrain:{...w.terrain,form:'plane',span,relief:0}})
  const ops=interpret(compile(session.world),{summary:'并排铺路',actions:[
    {action:'parallel',axis,count,width,spacing,surface:'asphalt',name:'道路'}
  ]},{...context,roadCount:count})
  const preview=session.propose(ops,'道路方向')
  assert.equal(session.world.nodes.length,0)
  const roads=compile(readWorld(JSON.parse(JSON.stringify(preview.world)))).ground.decks
  assert.equal(roads.length,count)
  session.discard(preview.id)
  assert.equal(session.revision,0)
  return roads.map(({curve,node})=>({name:node.name,start:curve.at(0).point,end:curve.at(1).point}))
}

test('each direction puts the start on the requested edge, keeping road order and centre spacing',()=>{
  for(const [forward,backward,along] of [['北到南','南到北',1],['西到东','东到西',0]] as const){
    for(const [span,count,width,spacing] of [[90,3,4,20],[57,4,2.5,8.5]]){
      const a=draft(forward,span,count,width,spacing)
      const b=draft(backward,span,count,width,spacing)
      const limit=(span-width)/2
      for(const [i,road] of a.entries()){
        const cross=(i-(count-1)/2)*spacing
        assert.ok(Math.abs(road.start[along]+limit)<1e-8)
        assert.ok(Math.abs(road.end[along]-limit)<1e-8)
        assert.ok(Math.abs(road.start[1-along]-cross)<1e-8)
        assert.ok(Math.abs(road.end[1-along]-cross)<1e-8)
        assert.deepEqual(b[i],{name:road.name,start:road.end,end:road.start})
      }
    }
  }
})

test('previous axis-only plans retain both their start and automatic spacing',()=>{
  assert.deepEqual(draft('南北'),draft('南到北',90,3,4,30))
  assert.deepEqual(draft('东西'),draft('西到东',90,3,4,30))
})

test('parallel grammar exposes ordered axes without relaxing road count or layout checks',()=>{
  const t=task(compile(blank()),{...context,roadCount:4},'从东向西铺四条并排的路')
  const choices=(t.schema.properties as any).actions.items.oneOf
  assert.equal(choices.length,1)
  const p=choices[0].properties
  assert.equal(p.action.const,'parallel')
  assert.deepEqual(p.count.enum,[4])
  assert.ok(choices[0].required.includes('axis'))
  assert.deepEqual(new Set(p.axis.enum),new Set(['北到南','南到北','西到东','东到西','南北','东西']))
  assert.throws(()=>draft('东到西',60,4,5,3),/放下/)
  assert.throws(()=>draft('北到南',60,4,5,20),/放下/)
})

test('a leading ordered pair constrains real planning and rejects a reversed reply',async()=>{
  const {suggest}=await import('../sdk/index.js')
  const site=compile(blank())
  for(const [request,axis] of [['自西向东排两条路','西到东'],['从南到北排两条路','南到北'],['北往南铺两条路','北到南']] as const){
    let calls=0
    const result=await suggest(async t=>{
      const props=(t.schema.properties as any).actions.items.oneOf[0].properties
      assert.deepEqual(props.axis.enum,[axis])
      const actual=calls++===0?axis[2]+'到'+axis[0]:axis
      return {model:'test',plan:{summary:'试铺',actions:[{name:'街巷',action:'parallel',axis:actual,width:3,count:2,spacing:11}]}}
    },site,context,request,[],new AbortController().signal)
    assert.equal(calls,2)
    assert.equal(result.ops.length,2)
  }
})

test('unordered, negated or contradictory bearings do not force an axis into the grammar',async()=>{
  const {bindHeading}=await import('../sdk/limited-planning.js')
  for(const request of ['不要从西到东','南北方向','从东向西或从西向东','从北到东','西侧从北向南']){
    assert.equal(bindHeading(task(compile(blank()),context,request),request),undefined)
  }
})
