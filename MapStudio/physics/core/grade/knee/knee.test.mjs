import {test} from 'node:test'
import assert from 'node:assert/strict'
import {judge,optionsFor,tryKnee} from './index.mjs'

function scene(){
  const id='出镜人',boxId='方形道具'
  const systems={
    rigid:{bodies:[{id:boxId,mode:'dynamic',shapes:[{type:'box'}]}],
      proxies:['Left','Right'].flatMap(s=>[
        {actor:id,joint:s+'Foot'},{actor:id,joint:s+'Shin',end:s+'Foot',radius:.04}])},
    actors:{tracks:{[id]:{rig:{heel:.03,toe:.02}}}},
    scene:{scene:{bodies:[{id:boxId,proxies:[{kind:'box'}]}]}}
  }
  const metadata={grade:{id,supports:[]},levelWalk:{},legAdjustment:{id}}
  return {systems,metadata,fps:24,frames:[]}
}

test('按实际绑定筛选可移动盒体，关节约束、腿骨缺失和同一版本叠加均跳过',()=>{
  const source=scene()
  const actions=optionsFor(source)
  assert.equal(actions.length,1)
  assert.equal(actions[0].boxId,'方形道具')
  for(const adjust of [t=>t.metadata.kneeAdjustment={},t=>t.metadata.legAdjustment.id='他人',
    t=>t.systems.rigid.joints=[{child:'方形道具'}],t=>t.systems.rigid.proxies.pop(),
    t=>t.systems.rigid.bodies[0].mode='fixed',t=>t.systems.scene.scene.bodies[0].proxies[0].kind='sphere']){
    const copy=structuredClone(source)
    adjust(copy)
    assert.deepEqual(optionsFor(copy),[])
    assert.throws(()=>tryKnee(copy,actions[0],()=>{}),/可移动箱体/)
  }
})

test('小腿改善但脚掌、支撑或箱轨恶化时拒绝，关联场景反应改变也拒绝',()=>{
  const original={shin:{depth:14},sole:{depth:1},drift:.5,hit:true}
  const candidate={...original,shin:{depth:3}}
  assert.deepEqual(judge(original,candidate,40,false),[])
  assert.equal(judge(original,original,0,false).length,1)
  assert.equal(judge(original,{...candidate,sole:{depth:4.01},drift:1.51,hit:false},100.01,true).length,5)
})

test('无接触时保留原走位，退回和中断时都释放求解器',()=>{
  const source=scene(),[action]=optionsFor(source)
  const rig=source.systems.rigid.proxies
  const q=[0,0,0,1],position=[20,1,0]
  const joints={}
  for(const side of ['Left','Right']){
    for(const [key,y] of [['Thigh',1],['Shin',.5],['Foot',.03],['Toes',.02]])
      joints[side+key]=[0,y,0]
  }
  const frame={tick:0,actors:[{id:action.id,joints}],bodies:[{id:action.boxId,proxies:[
    {kind:'box',position,rotation:q,size:[.3,.3,.3]}]}],channels:{
    rigid:{contacts:[],proxies:rig.map((p,i)=>({...p,id:String(i),position:[0,.25,0],rotation:q}))}}}
  let count=0
  const open=()=>({length:1,at:()=>frame,dispose:()=>count++})
  const original=structuredClone(source)
  const result=tryKnee(source,action,open)
  assert.equal(result.project,undefined)
  assert.match(result.note,/保留当前镜头/)
  assert.throws(()=>tryKnee(source,action,open,()=>{throw Error('取消')}),/取消/)
  assert.equal(count,2)
  assert.deepEqual(source,original)
})
