import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {createTake} from '../../../index.mjs'
import {surfaceTake,bedBackend} from './index.mjs'
import {backend,observe} from './solve.mjs'

const sha=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
function plane(sign=1){
  const p={positions:[-1,0,-1,0,0,sign,1,0,-1],indices:[0,1,2]}
  const geometry=sha(p)
  const item={id:'floor',position:[0,0,0],rotation:[0,0,0,1],collision:'floor',scale:[1,1,1],geometry}
  const record={hash:geometry,triangles:1,primitives:[p]}
  const body={id:item.id,mode:'static',position:item.position,rotation:item.rotation,
    shapes:[{type:'box',ground:true,size:[2,.1,2]}]}
  return {systems:{scene:{scene:{bodies:[item],meshes:{[geometry]:record}}},rigid:{bodies:[body]}}}
}
test('地面替换保留原有物体编号和有向面，不接收混合材料、动态体或变动过的摘取面',()=>{
  const base=plane(),args={bodyId:'floor'}
  const v=surfaceTake(base,args)
  assert.deepEqual(base,plane())
  assert.deepEqual(v.systems.scene,base.systems.scene)
  assert.equal(v.systems.rigid.bodies[0].shapes[0].type,'bedmesh')
  assert.throws(()=>surfaceTake(plane(-1),args),/退化/)
  for(const tamper of [
    b=>b.mode='dynamic',b=>b.shapes[0].friction=1,b=>b.shapes.push({type:'box'}),b=>b.rotation=[1,0,0,0]
  ]){
    const src=plane()
    tamper(src.systems.rigid.bodies[0])
    assert.throws(()=>surfaceTake(src,args))
  }
  Object.values(base.systems.scene.scene.meshes)[0].primitives[0].positions[0]+=.01
  assert.throws(()=>surfaceTake(base,args),/重新摘取/)
})
test('三角面后端拒绝退化、坏索引和不支持的变换，普通刚体后端不会把它当盒子',()=>{
  const {rigid}=surfaceTake(plane(),{bodyId:'floor'}).systems
  for(const change of [{indices:[0,2,1.5]},{indices:[3,2,1]},{indices:[0,0,1]},
                       {edgeMode:'missing'},{positions:[NaN,0,1]},{rotation:[1,0,0,0]}]){
    const c=structuredClone(rigid)
    Object.assign(c.bodies[0].shapes[0],change)
    assert.throws(()=>bedBackend({},c))
  }
  assert.throws(()=>createTake({format:'cine/take@1',fps:24,frames:[{},{}],systems:{rigid}}),/Unknown collider type/)
})
const home=process.env.BED_HOME
const read=async (run,label)=>JSON.parse(await readFile(join(home,'grade/bedmesh',run,label+'.json')))
for(const [run,old] of [['run-ECYe0U','run-3X98p3'],['run-ByBZC0','run-Rml1U1']]){
  test(run+' 六份工程输入、位置与冲量记录可重建，力事件读取不改变运动',{skip:!home},async()=>{
    const {source,records}=await read(run,'report')
    assert.equal(records.length,6)
    for(const entry of records){
      const {name,stamp,proof,metrics}=entry
      const [shot,edgeMode]=name.split('-')
      const base=JSON.parse(await readFile(join(home,'grade',source,shot+'.take.json')))
      const {grade}=base.metadata
      const t=edgeMode==='boxes'?base:surfaceTake(base,{bodyId:grade.bedId,edgeMode})
      assert.equal(sha(base),stamp)
      assert.equal(sha(t),entry.token)
      assert.equal(sha(await read(run,name+'.take')),entry.token)
      assert.equal(sha(await read(run,name)),proof)
      for(const suffix of ['hits','steps','response']){
        assert.equal(sha(await read(run,name+'.'+suffix)),entry[suffix])
        if(suffix!=='response')assert.equal(sha(await read(old,name+'.'+suffix)),entry[suffix])
      }
      assert.equal(sha(await read(old,name)),proof)
      assert(metrics.forces>0)
      assert.equal(metrics.side===null,metrics.resolved===0)
    }
  })
}
test('从连片网格重新求解 147 帧，回读力事件和逐步箱轨，倒序后再次到达片尾',{skip:!home},async()=>{
  const run='run-ECYe0U',name='forward-fixed'
  const t=await read(run,name+'.take')
  const {actor:id,crate:boxId}=t.metadata.port.extras
  const result=await observe(t,{id,boxId,floorId:t.metadata.grade.bedId})
  const expected=(await read(run,'report')).records.find(e=>e.name===name)
  for(const [key,value] of Object.entries({proof:result.raw,hits:result.hits,steps:result.steps,response:result.response})){
    assert.equal(sha(value),expected[key])
  }
  const timeline=createTake(t,{rigid:backend})
  try{
    for(const tick of [timeline.length-1,Math.floor(timeline.length/2),0,timeline.length-1]){
      const frame=timeline.at(tick)
      const proxy=frame.bodies.find(b=>b.id===boxId).proxies[0]
      for(const field of ['position','rotation'])assert.deepEqual(proxy[field],result.raw.frames[tick].box[field])
    }
  }finally{timeline.dispose()}
})
