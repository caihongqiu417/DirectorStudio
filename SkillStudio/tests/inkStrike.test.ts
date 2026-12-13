import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import * as T from 'three'
import {StrikeFx,type StrikeLayer} from '../app/strikeFx.js'
import {actorAt,emptyProject,modify,projectSchema,Session} from '../sdk/document.js'
import {createStrike} from '../sdk/fighter.js'
import {createRuntime} from '../sdk/runtime.js'
import type {Skill} from '../sdk/model.js'

const kinds=['basic','heavy','rising','empowered','sweep'] as const
type Kind=typeof kinds[number]
const center={x:2,y:.75,z:-1}
const pos={x:2,y:1.72,z:.47}
function sample(kind:Kind,amplitude=1,weight=1,age=0,shade:'ink'|'light'='ink'):StrikeLayer{
  const skill:Skill={...createStrike(kind),expression:{shade,amplitude,weight}}
  return {skill,time:skill.release+age,center,yaw:0,contacts:[
    {shot:0,target:13,time:skill.release,immune:false,pos}]}
}
const mesh=(root:T.Object3D,part:string)=>root.getObjectByName('VFX/'+part) as T.Mesh<T.BufferGeometry,T.ShaderMaterial>
function stream(root:T.Object3D,part:string){
  const m=mesh(root,part)
  if(!m.visible||!m.parent?.visible)return new Float32Array()
  const g=m.geometry
  const attr=g.getAttribute('position') as T.InterleavedBufferAttribute
  const a=attr.data.array.slice(0,attr.data.updateRanges[0].count) as Float32Array
  assert.equal(attr.data.stride,9)
  assert.ok(a.every(Number.isFinite))
  for(let i=0;i<g.drawRange.count;i++)assert.ok(g.index!.getX(i)*9<a.length)
  return a
}
function outer(a:Float32Array){
  const points:T.Vector3[]=[]
  let length=0
  for(let i=0;i<a.length;i+=9){
    if(a[i+4]!==1)continue
    const p=new T.Vector3().fromArray(a,i)
    if(points.length)length+=p.distanceTo(points.at(-1)!)
    points.push(p)
    if(a[i+3]===1)return {length,tip:p}
  }
  throw Error('缺少主弧的出手端点')
}
const body='body/ribbon',lines='impact/ribbon',stars='impact/spark'

test('五种挥击的幅度只改变弧长和笔触，力道只改变接触爆发和余势',()=>{
  const scene=new T.Scene(),fx=new StrikeFx(scene)
  for(const kind of kinds){
    function read(amplitude:number,weight:number,t=0){
      fx.update([sample(kind,amplitude,weight,t)])
      const arc=stream(scene,body),shards=stream(scene,lines)
      return {arc,shards}
    }
    const small=read(.4,1),normal=read(1,1),wide=read(1.8,1),heavy=read(1.8,1.8)
    const [a,b,c]=[small,normal,wide].map(r=>outer(r.arc))
    assert.ok(a.length<b.length&&b.length<c.length,kind)
    assert.deepEqual(a.tip,c.tip)
    assert.deepEqual(small.shards,wide.shards)
    assert.deepEqual(heavy.arc,wide.arc)
    assert.ok(heavy.shards.length>wide.shards.length)
    assert.equal(read(1,.4,.34).shards.length,0)
    assert.ok(read(1,1.8,.23).shards.length>0)
    assert.equal(read(1,1.8,.53).shards.length,0)
  }
  fx.dispose()
})

test('墨底使用常规透明混合与深度测试，亮色和旧工程可在同一池中复原',()=>{
  const scene=new T.Scene(),fx=new StrikeFx(scene)
  const ink=sample('basic'),light=sample('basic',1,1,0,'light')
  const legacy=structuredClone(light)
  delete legacy.skill.expression
  const frozen=structuredClone(ink)
  fx.update([legacy])
  const arc=stream(scene,body),spark=stream(scene,stars),sheet=mesh(scene,body).material
  const tint=sheet.uniforms.tint.value.clone()
  assert.equal(sheet.uniforms.inkMode.value,false)
  fx.update([ink,light])
  assert.equal(mesh(scene,body).material,sheet)
  assert.match(sheet.fragmentShader,/if\s*\(inkMode\)/)
  for(const name of [body,'trail/ribbon',lines]){
    const {material:m}=mesh(scene.children[0],name)
    assert.equal(m.blending,T.NormalBlending)
    assert.ok(m.depthTest&&!m.depthWrite)
    assert.ok(m.uniforms.inkMode.value)
    assert.ok(Math.max(...m.uniforms.tint.value.toArray())<.025)
    assert.ok(Math.max(...m.uniforms.accent.value.toArray())>.25)
    assert.ok(!mesh(scene.children[1],name).material.uniforms.inkMode.value)
  }
  const main=stream(scene,body)
  assert.ok(main.some((v,i)=>i%9===8&&v>.98))
  assert.ok(stream(scene,stars).length<spark.length)
  const e=stream(scene,lines)
  for(let i=0;i<e.length;i+=9)assert.ok(e[i+1]>center.y)
  assert.deepEqual(ink,frozen)
  fx.update([])
  assert.ok(scene.children.every(o=>!o.visible))
  fx.update([light])
  assert.equal(sheet.uniforms.inkMode.value,false)
  assert.deepEqual(sheet.uniforms.tint.value,tint)
  assert.deepEqual(stream(scene,body),arc)
  assert.deepEqual(stream(scene,stars),spark)
  fx.dispose()
  assert.equal(scene.children.length,0)
})

test('接触锚定世界坐标，落空、关闭与回拖不产生残留或地面爆发',()=>{
  const scene=new T.Scene(),fx=new StrikeFx(scene)
  const active=sample('rising',1.6,1.3,.03)
  fx.update([active])
  const first=stream(scene,lines)
  assert.ok(first.length)
  const spark=stream(scene,stars)
  assert.ok(new T.Vector3().fromArray(spark).distanceTo(pos)<1e-5)
  for(const layer of [
    {...active,contacts:[]},{...active,contacts:[{...active.contacts[0],target:-1}]},
    {...active,skill:{...active.skill,impact:false}},sample('heavy',1,1,-.02)
  ]){
    fx.update([layer])
    assert.ok(stream(scene,body).length)
    assert.ok(!stream(scene,lines).length&&!stream(scene,stars).length)
  }
  fx.update([{...active,center:{...center,x:-5},contacts:[...active.contacts,...active.contacts]}])
  assert.deepEqual(stream(scene,lines),first)
  fx.update([sample('basic',1,1,.68)])
  fx.update([active])
  assert.deepEqual(stream(scene,lines),first)
  fx.update([{...active,skill:{...active.skill,melee:undefined,pattern:'flight'}}])
  assert.ok(!stream(scene,body).length)
  fx.dispose()
})

test('从空工程预览、取消、采用和序列化重开，换入口与站位后 WASM 判定仍独立于表现',async()=>{
  const engine=await createRuntime(await readFile(new URL('../public/runtime.wasm',import.meta.url)))
  const session=new Session(emptyProject())
  const skill=createStrike('heavy')
  delete skill.expression
  session.propose({...session.current,skills:[skill],actors:[actorAt(8,'astral',0,0,0),actorAt(13,'ember',1,1.4,0)],
    previewEntry:skill.id,slots:[{id:'keep',name:'第一招',entry:skill.id,role:'basic'}]})
  session.accept()
  const edited=modify(session.current,skill.id,{expression:{shade:'ink',amplitude:1.8,weight:.4}})
  session.propose(edited)
  session.cancel()
  assert.deepEqual(session.current.skills[0],skill)
  session.propose(edited)
  session.accept()
  const saved=projectSchema.parse(JSON.parse(JSON.stringify(session.accepted)))
  assert.deepEqual(saved,edited)
  const scene=new T.Scene(),fx=new StrikeFx(scene)
  for(const sign of [1,-1]){
    for(const miss of [false,true]){
      const actors=[actorAt(8,sign===1?'astral':'ranger',0,0,0),actorAt(13,'ember',1,sign*(miss?5:1.4),0)]
      const q=projectSchema.parse({...saved,actors,slots:[{...saved.slots![0],role:sign===1?'basic':'ultimate'}]})
      const aim=actors[1].pos,origin={x:0,y:1,z:0}
      let observed=false
      for(let f=0;f<=36;f++){
        const time=f/30
        const frame=engine.sample(q.skills[0],actors,time,origin,aim)
        assert.deepEqual(frame,engine.sample(skill,actors,time,origin,aim))
        fx.update([{skill:q.skills[0],time,center:actors[0].pos,yaw:sign*Math.PI/2,contacts:frame.contacts}])
        const burst=stream(scene,lines).length>0
        if(burst)assert.ok(frame.contacts.some(c=>c.target===13&&c.time<=time))
        observed||=burst
      }
      assert.equal(observed,!miss)
    }
  }
  fx.dispose()
})
