import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {Aura,type AuraLayer} from '../app/aura.js'
import {sampleTravel} from '../contrib/movement/index.js'

const styles=['through','return'] as const
const origin={x:0,y:0,z:0}
function dash(travel:AuraLayer['travel'],time=.25,distance=4):AuraLayer{
  const duration=.5
  const state=sampleTravel({mode:'dash',duration,range:Math.abs(distance)},
    [{id:1,pos:origin}],time,{...origin,z:distance})[1]
  return {kind:'dash',travel,time,duration,start:origin,pos:state.pose.pos,
    height:1.8,color:'#45b7ff',accent:'#ffb84d'}
}

// 直接读当前帧提交的顶点和索引。回拖时池中未使用的上一帧数据不参与比较。
function fixture(){
  const scene=new T.Scene(),fx=new Aura(scene)
  function sample(...layers:AuraLayer[]){
    fx.update(layers)
    const draws:{name:string,vertices:number[][],indices:number[]}[]=[]
    scene.traverseVisible(mesh=>{
      if(!(mesh instanceof T.Mesh)||!mesh.name.startsWith('VFX/'))return
      const g:T.BufferGeometry=mesh.geometry
      const {data}=g.getAttribute('position') as T.InterleavedBufferAttribute
      const count=data.updateRanges[0].count/data.stride
      const vertices=Array.from({length:count},(_,i)=>
        Array.from(data.array.slice(i*data.stride,(i+1)*data.stride)))
      const indices=Array.from(g.index!.array.slice(0,g.drawRange.count))
      assert.ok(indices.every(i=>i<count))
      assert.ok(vertices.every(row=>row.every(Number.isFinite)))
      draws.push({name:mesh.name,vertices,indices})
    })
    return draws
  }
  return {sample,scene,fx}
}

test('dash travel styles retain distinct silhouettes and replay without frame history',()=>{
  const {sample,scene,fx}=fixture()
  const through=dash('through'),back=dash('return')
  const a=sample(through),b=sample(back)
  assert.deepEqual(a.map(d=>d.name),['VFX/status/ribbon','VFX/status/spark'])
  // 单看同一身高处的主光带，回位应穿越轴线，穿身应保持在一侧。
  for(const [first,crosses] of [[a[0],false],[b[0],true]] as const){
    const path=first.vertices
    const end=path.findIndex(v=>v[3]===1)
    const centers=path.slice(0,end).filter((_,i)=>i%2===0).map((v,i)=>(v[0]+path[2*i+1][0])/2)
    assert.equal(Math.min(...centers)<0&&Math.max(...centers)>0,crosses)
  }
  assert.deepEqual(sample(through,back),[...a,...b])
  sample(dash('return',.58,-6),dash('through',.42))
  assert.deepEqual(sample(),[])
  assert.deepEqual(sample(back),b)
  assert.deepEqual(sample(through),a)
  fx.dispose()
  assert.equal(scene.children.length,0)
})

test('wake follows world-space travel direction with a clear front and bounded length',()=>{
  const {sample,fx}=fixture()
  for(const style of styles){
    const layer=dash(style,.25,24)
    const points=sample(layer).flatMap(draw=>draw.vertices)
    assert.ok(points.length>0)
    const z=layer.pos.z,h=layer.height
    assert.ok(points.every(([x,y,p])=>Math.abs(x)<h*.55&&y>=0&&y<h&&p<=z+.00001&&p>=z-2.251*h))
    for(const angle of [Math.PI,1.3]){
      const start={x:6,y:.3,z:-11}
      const transform=(v:T.Vector3)=>v.applyAxisAngle(new T.Vector3(0,1,0),angle).add(start)
      const pos=transform(new T.Vector3(0,0,z))
      const rotated=sample({...layer,start,pos}).flatMap(draw=>draw.vertices)
      assert.equal(rotated.length,points.length)
      points.forEach((p,i)=>{
        const expected=transform(new T.Vector3().fromArray(p))
        assert.ok(expected.distanceTo(new T.Vector3().fromArray(rotated[i]))<.00001)
      })
    }
  }
  fx.dispose()
})

test('stationary, inactive and finished dashes are silent, with a brief decaying tail on arrival',()=>{
  const {sample,fx}=fixture()
  for(const style of styles){
    for(const layer of [dash(style,0),dash(style,-.02),dash(style,.25,0),dash(style,.71)]){
      assert.deepEqual(sample(layer),[])
    }
    const peak=(time:number)=>Math.max(0,...sample(dash(style,time)).flatMap(d=>d.vertices.map(v=>v[8])))
    assert.ok(peak(.5)>peak(.57)&&peak(.57)>0)
    assert.equal(peak(.7),0)
  }
  fx.dispose()
})

test('travel flag is scoped to dash and keeps the legacy round trip separate',()=>{
  const {sample,fx}=fixture()
  const layer=dash(undefined,.31)
  assert.ok(sample(layer).length>0)
  for(const kind of ['return','launch','blink','push','shield'] as const){
    const original=sample({...layer,kind})
    for(const travel of styles)assert.deepEqual(sample({...layer,kind,travel}),original)
  }
  assert.notDeepEqual(sample({...layer,kind:'return'}),sample({...layer,travel:'return'}))
  fx.dispose()
})
