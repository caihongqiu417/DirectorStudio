import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import * as T from 'three'
import {createSkill,emptyProject} from '../sdk/document.js'
import {createRuntime} from '../sdk/runtime.js'
import type {Frame,Skill} from '../sdk/model.js'
import {Effects} from '../vfx/index.js'
import {createForm} from '../vfx/generator.js'

const base:Skill={...createSkill('试色','shade'),release:.4,area:2.4,trail:.42,size:.46,
  color:'#18bdfa',accent:'#ffe79f',glow:1,body:true,tail:true,charge:true,impact:true}
const ink:Skill={...base,expression:{shade:'ink',weight:1,amplitude:1}}
const origin={x:0,y:1,z:0},aim={x:0,y:0,z:4}
const empty:Frame={shots:[],contacts:[],statuses:[]}
const pos={x:0,y:1,z:2}
const flying:Frame={...empty,shots:[{id:0,target:2,pos,progress:.5,trail:[origin,pos]}]}
const contact={pos:aim,time:1,shot:0,target:-1,immune:false}
const hit:Frame={...empty,contacts:[contact]}

function draw(fx:Effects,name:string){
  const child=fx.root.getObjectByName('VFX/'+name)
  assert.ok(child instanceof T.Mesh&&child.visible,name)
  return child as T.Mesh<T.BufferGeometry,T.ShaderMaterial>
}
function stream(mesh:T.Mesh){
  const p=mesh.geometry.getAttribute('position') as T.InterleavedBufferAttribute
  const values=p.data.array.slice(0,p.data.updateRanges[0].count) as Float32Array
  assert.ok(values.every(Number.isFinite))
  return values
}

test('真实 WASM 飞行、定点和扇形的接触及轨迹不随外观变化',async()=>{
  const engine=await createRuntime(await readFile(new URL('../public/runtime.wasm',import.meta.url)))
  const p=emptyProject()
  const at={...p.actors[0].pos,y:1.1}
  const fx=new Effects()
  for(const pattern of ['flight','field','sweep'] as const){
    const s:Skill={...base,pattern,shape:'orb',target:'ground'}
    const dark={...s,expression:ink.expression}
    let body=false,impact=false
    for(let i=0;i<80;i++){
      const time=i/30
      const frame=engine.sample(dark,p.actors,time,at,p.aim)
      assert.deepEqual(frame,engine.sample(s,p.actors,time,at,p.aim))
      fx.sample(dark,frame,p.actors,time,at,p.aim)
      for(const child of fx.root.children){
        if(!child.visible)continue
        assert.ok(child instanceof T.Mesh&&child.material.uniforms.inkMode.value)
        body||=child.name==='VFX/body/surface'
        impact||=child.name==='VFX/impact/ribbon'
      }
    }
    assert.equal(body,pattern==='flight')
    assert.ok(impact)
  }
  fx.dispose()
})

test('五类墨色主体均有不透明、写深度的暗面，亮边和光粒分开提交',()=>{
  const fx=new Effects()
  for(const shape of ['orb','wing','crystal','custom','ring'] as const){
    for(const color of ['#ffffff','#000000',base.color]){
      const s={...ink,shape,form:createForm(),color,accent:color}
      fx.sample(s,flying,[],.76,origin,aim)
      const solid=draw(fx,'body/surface'),spark=draw(fx,'body/spark')
      const {material:m}=solid
      assert.equal(m.transparent,false)
      assert.equal(m.depthWrite,true)
      assert.equal(m.blending,T.NormalBlending)
      assert.equal(spark.material.blending,T.AdditiveBlending)
      assert.equal(m.uniforms.inkMode.value,true)
      assert.ok(Math.max(...m.uniforms.tint.value.toArray())<.02)
      assert.ok(Math.max(...m.uniforms.accent.value.toArray())>.4)
      const values=stream(solid)
      assert.ok(values.length>0)
      for(let i=8;i<values.length;i+=9)assert.equal(values[i],1)
    }
  }
  fx.dispose()
})

test('模式切换复用同一材质，墨迹沿路径展开且不改变挂点、颜色和灯光的恢复',()=>{
  const fx=new Effects()
  const light:Skill={...base,expression:{shade:'light',weight:1,amplitude:1}}
  function snapshot(s:Skill){
    fx.sample(s,flying,[],.76,origin,aim)
    const ribbon=draw(fx,'trail/ribbon')
    const u=ribbon.material.uniforms
    assert.equal(ribbon.material.blending,T.NormalBlending)
    return {id:ribbon.material.uuid,vertices:stream(ribbon),tint:u.tint.value.clone(),
      accent:u.accent.value.clone(),ink:u.inkMode.value,peak:fx.emission.flight.peak}
  }
  const original=snapshot(base),dark=snapshot(ink)
  assert.equal(original.id,dark.id)
  assert.ok(dark.peak>0&&dark.peak<original.peak)
  assert.ok(dark.ink&&!original.ink)
  const width=(a:Float32Array)=>Math.max(...a.filter((_,i)=>i%9===0))
  assert.ok(width(dark.vertices)>width(original.vertices))
  const n=dark.vertices.length
  for(const [i,v] of [pos.x,pos.y,pos.z].entries()){
    assert.ok(Math.abs(.5*(dark.vertices[n-18+i]+dark.vertices[n-9+i])-v)<1e-6)
  }
  assert.deepEqual(snapshot(light),original)
  assert.deepEqual(snapshot(ink),dark)
  assert.deepEqual(snapshot(base),original)
  fx.dispose()
})

test('各类范围命中的非加色墨痕只铺一次，遵守半径、楼层、免疫和开关',()=>{
  const fx=new Effects()
  const raised={...aim,y:2.5}
  const event={...contact,pos:raised}
  function ribbon(s:Skill,frame:Frame,time=1.18){
    fx.sample(s,frame,[],time,origin,raised)
    const mesh=draw(fx,'impact/ribbon')
    assert.equal(mesh.material.transparent,true)
    assert.equal(mesh.material.blending,T.NormalBlending)
    return stream(mesh)
  }
  function wash(values:Float32Array){
    const points=[]
    for(let i=0;i<values.length;i+=9){
      if(Math.abs(values[i+1]-raised.y-.014)>1e-6)continue
      const r=Math.hypot(values[i]-raised.x,values[i+2]-raised.z)
      assert.ok(r<base.area)
      points.push(values[i+8])
    }
    return points
  }
  for(const burst of ['bloom','spiral','shards','wave'] as const){
    const s={...ink,look:{burst}}
    const one={...hit,contacts:[event]}
    const values=ribbon(s,one),alpha=wash(values)
    assert.ok(alpha.length>150&&Math.max(...alpha)>.9)
    assert.equal(wash(ribbon({...base,look:{burst}},one)).length,0)
    assert.equal(wash(ribbon(s,{...hit,contacts:[event,{...event,target:2,secondary:true}]})).length,alpha.length)
    assert.equal(wash(ribbon(s,{...hit,contacts:[{...event,immune:true}]})).length,0)
    assert.deepEqual(ribbon(s,one),values)
  }
  fx.sample({...ink,impact:false},hit,[],1.18,origin,aim)
  assert.ok(!fx.root.children.some(c=>c.visible))
  fx.sample(ink,hit,[],1.81,origin,aim)
  assert.ok(!fx.root.children.some(c=>c.visible))
  fx.dispose()
})
