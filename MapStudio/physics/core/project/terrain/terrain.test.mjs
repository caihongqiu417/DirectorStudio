import test from 'node:test'
import assert from 'node:assert/strict'
import {exportScene,tiles,surfaces,encodeDocument} from './scene.mjs'
import {readPack} from '../pack.mjs'
import {mannequin} from './geometry.mjs'

function rig(x,z=0){
  const j={Pelvis:[x,.9,z],Spine:[x,1,z],Chest:[x,1.25,z],Neck:[x,1.45,z],Head:[x,1.6,z]}
  for(const [name,side] of [['Left',1],['Right',-1]]){
    for(const [bone,w,y,d] of [['Thigh',.1,.85,0],['Shin',.12,.44,.04],['Foot',.12,.07,0],['Toes',.12,.04,.12],
        ['UpperArm',.2,1.39,0],['Forearm',.36,1.12,.07],['Hand',.39,1,.22]])j[name+bone]=[x+w*side,y,z+d]
  }
  return j
}
const bind={actor:'one',props:['hinged']}
const blank=()=>({fps:30,title:'空场排练',frames:[{}, {},{}],dynamicIds:['hinged'],systems:{scene:{scene:{}}}})
const opened=(sign,onClose=()=>{})=>()=>({
  at(tick){
    const q=tick*.15*sign
    return {tick,actors:[{id:'one',joints:rig(sign*(1+tick*.01),.3)}],channels:{},
      bodies:[{id:'hinged',proxies:[{kind:'box',position:[2*sign,1,0],rotation:[0,Math.sin(q),0,Math.cos(q)],size:[.1,2,.8]}]}]}
  },dispose:onClose
})

test('从空场输入打包、换位反向并保留可编辑的关键帧',async()=>{
  const source=blank(),saved=structuredClone(source)
  for(const sign of [1,-1]){
    let closed=0
    const p=await exportScene(source,bind,opened(sign,()=>closed++))
    assert.equal(closed,1)
    assert.deepEqual(source,saved)
    const {doc,signature}=await readPack(p.archive)
    assert.equal(doc.actors[0].path[2].position.x,-sign*1.02)
    assert.equal(doc.props[0].motion.length,3)
    assert.equal(doc.props[0].motion[0].position.x,-2*sign)
    assert.equal(doc.fps,30)
    assert.equal(p.plan.joints.length,19*3*3)
    assert.deepEqual(doc.props[0].motion.map(k=>k.frame),[0,1,2])
    assert.equal(signature,(await readPack(await encodeDocument(doc,p.models))).signature)
    const model=p.models.values().next().value
    model[32]^=1
    await assert.rejects(encodeDocument(doc,p.models),/摘要/)
  }
})
test('地表切块不漏边界，不重复单元，满足单块粒子和样本上限',()=>{
  for(const [x,z,d] of [[2,83,360],[49,94,124],[36,35,360],[13,2,24]]){
    const keys=new Set()
    for(const {cells,indices} of tiles(x,z,d)){
      assert.ok(cells.length<=1200&&cells.length*d<=300000&&indices.length<=9000)
      for(let i=0;i<indices.length;i+=6){
        const start=cells[indices[i]]
        assert.deepEqual(indices.slice(i,i+6).map(i=>cells[i]-start),[0,x,x+1,0,x+1,1])
        assert(!keys.has(start));keys.add(start)
      }
    }
    assert.equal(keys.size,(x-1)*(z-1))
  }
  assert.throws(()=>tiles(1,2,1))
})
test('保留真实高度变化，水面或挂布拓扑改变时停止',()=>{
  const row=y=>({channels:{environment:{surfaces:[{kind:'water',id:'pool',nx:2,nz:2,bounds:[3,-2],dx:.1,dz:.3,y:.7,height:[0,0,y,0]}]}}})
  const [m,n]=[row(0),row(.02)]
  const [panel]=surfaces([m,n])
  assert.equal(panel.frames[1][7],.72)
  n.channels.environment.surfaces[0].bounds[0]++
  assert.throws(()=>surfaces([m,n]),/高度场/)
  const cloth=i=>({channels:{cloth:{items:[{id:'sheet',vertices:[[0,0,0],[1,0,0],[0,1,0]],triangles:[[0,1,i]]}]}}})
  assert.throws(()=>surfaces([cloth(2),cloth(1)]),/拓扑/)
})
test('拒绝缺骨、跨帧跳号、无效帧率与重复编号，异常也会释放求解器',async()=>{
  const a=rig(0),b=rig(1)
  delete b.LeftHand
  assert.throws(()=>mannequin([a,b],24),/骨架/)
  await assert.rejects(exportScene({...blank(),fps:23.976},bind,opened(1)),/帧率/)
  await assert.rejects(exportScene(blank(),{...bind,props:['p','p']},opened(1)),/独立/)
  let closed=false
  await assert.rejects(exportScene(blank(),bind,()=>({at:()=>({tick:3}),dispose(){closed=true}})),/连续/)
  assert.ok(closed)
})
