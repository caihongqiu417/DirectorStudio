import {test} from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {StrikeFx,type StrikeLayer} from '../app/strikeFx.js'
import {createStrike} from '../sdk/fighter.js'
const kinds=['basic','heavy','rising','empowered','sweep'] as const
const center={x:-2,y:0,z:3}
function layer(kind:typeof kinds[number],age=0):StrikeLayer{
  const skill=createStrike(kind)
  return {skill,time:skill.release+age,center,yaw:Math.PI/2,
    contacts:[{shot:0,target:2,time:skill.release,immune:false,pos:{x:-.55,y:.96,z:3}}]}
}
function geometry(group:T.Object3D){
  const out:Record<string,Float32Array>={}
  group.traverseVisible(mesh=>{
    if(!(mesh instanceof T.Mesh))return
    const g=mesh.geometry as T.BufferGeometry
    const attr=g.getAttribute('position') as T.InterleavedBufferAttribute
    const used=attr.data.updateRanges[0].count
    const indices=g.getIndex()!
    assert.ok(g.drawRange.count>0)
    for(let i=0;i<g.drawRange.count;i++)assert.ok(indices.getX(i)<used/9)
    const values=attr.data.array.slice(0,used) as Float32Array
    assert.ok(values.every(Number.isFinite))
    out[mesh.name]=values
  })
  return out
}
test('五种主动光弧有不同轮廓，世界空间朝向正确，倒拖无积分误差',()=>{
  const scene=new T.Scene(),fx=new StrikeFx(scene),cuts=new Set<string>()
  for(const kind of kinds){
    fx.update([layer(kind)])
    const before=geometry(scene)
    const body=before['VFX/body/ribbon']
    assert.ok(body)
    // 强化和重击在主光弧之后还写入延时余辉，只取主弧 u=v=1 处。
    let n=0
    while(n<body.length&&(body[n+3]!==1||body[n+4]!==1))n+=9
    assert.ok(n<body.length)
    assert.ok(body[n]>center.x+1.35)
    assert.ok(Math.abs(body[n+1]-.99)<1e-4)
    assert.ok(Math.abs(body[n+2]-center.z)<1e-4)
    cuts.add(Array.from(body.slice(0,3)).join(','))
    for(const age of [.06,.2,.33,.6,-.03]){
      fx.update([layer(kind,age)])
      geometry(scene)
    }
    fx.update([layer(kind)])
    assert.deepEqual(geometry(scene),before)
  }
  assert.equal(cuts.size,5)
  fx.dispose()
  assert.equal(scene.children.length,0)
})
test('只有真实接触才发出火星，落空、地面、出手前和关反馈均无爆点',()=>{
  const scene=new T.Scene(),fx=new StrikeFx(scene),active=layer('heavy',.04)
  const marker={...active.contacts[0],target:-1}
  for(const sample of [
    {...active,contacts:[]},{...active,contacts:[marker]},layer('heavy',-.02),
    {...active,skill:{...active.skill,impact:false}}
  ]){
    fx.update([sample])
    const g=geometry(scene)
    assert.ok(g['VFX/body/ribbon'])
    assert.ok(!Object.keys(g).some(name=>name.startsWith('VFX/impact/')))
  }
  fx.update([active])
  assert.ok(geometry(scene)['VFX/impact/spark'].length)
  fx.update([layer('heavy',.55)])
  assert.deepEqual(geometry(scene),{})
  fx.dispose()
})
test('手别镜像、关闭尾丝、多层切入与二次播放复用批次',()=>{
  const scene=new T.Scene(),fx=new StrikeFx(scene),right=layer('basic',.053)
  const left={...right,skill:{...right.skill,hand:'left' as const,tail:false}}
  fx.update([right])
  const a=geometry(scene)['VFX/body/ribbon']
  fx.update([left])
  const g=geometry(scene)
  const b=g['VFX/body/ribbon']
  assert.ok(!g['VFX/trail/ribbon'])
  for(let i=0;i<a.length;i+=9){
    assert.ok(Math.abs(a[i]-b[i])<1e-5)
    assert.ok(Math.abs(a[i+1]-b[i+1])<1e-5)
    assert.ok(Math.abs(a[i+2]+b[i+2]-center.z*2)<1e-5)
  }
  fx.update([left,right])
  const ids=scene.children.map(c=>c.uuid)
  fx.update([])
  assert.deepEqual(geometry(scene),{})
  fx.update([right,left])
  assert.deepEqual(scene.children.map(c=>c.uuid),ids)
  fx.dispose()
})
