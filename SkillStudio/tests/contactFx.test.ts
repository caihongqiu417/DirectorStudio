import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import * as T from 'three'
import {ContactFx,type ContactLayer} from '../app/contactFx.js'
import {createStrike} from '../sdk/fighter.js'
import {createRuntime} from '../sdk/runtime.js'
import {emptyProject} from '../sdk/document.js'

const center={x:1,y:1.7,z:-2},pos={x:1,y:2.61,z:0}
const hit={target:2,shot:0,time:.35,pos,immune:false}
const layer:ContactLayer={center,skill:createStrike('basic'),time:.42,contacts:[hit]}

function sample(fx:ContactFx,...layers:ContactLayer[]){
  fx.update(layers)
  assert.equal(fx.root.children.length,1)
  const mesh=fx.root.children[0] as T.Mesh<T.BufferGeometry,T.MeshBasicMaterial>
  assert.equal(mesh.material.blending,T.NormalBlending)
  assert.ok(mesh.material.depthTest&&!mesh.material.depthWrite)
  const g=mesh.geometry,n=g.drawRange.count
  assert.equal(mesh.visible,n>0)
  if(!n)return []
  const p=g.getAttribute('position') as T.InterleavedBufferAttribute
  const c=g.getAttribute('color')
  assert.ok(n<=p.count&&n%3===0)
  assert.equal(p.data.updateRanges[0].count,n*p.data.stride)
  return Array.from({length:n},(_,i)=>{
    const values=[p.getX(i),p.getY(i),p.getZ(i),c.getX(i),c.getY(i),c.getZ(i),c.getW(i)]
    assert.ok(values.every(Number.isFinite))
    return values
  })
}

test('实际地面高度与水平速度独立于躯干接触点，脚下留空，回拖逐顶点相同',()=>{
  const fx=new ContactFx()
  const a=sample(fx,layer)
  assert.ok(a.length>0)
  assert.ok(a.every(([x,y,z])=>z>=pos.z&&Math.abs(x-pos.x)>.24&&y>center.y&&y<center.y+.2))
  const raised={...layer,floorAt:()=>4.1,incoming:()=>({x:layer.skill.speed,y:-1,z:0})}
  const b=sample(fx,raised)
  assert.equal(b.length,a.length)
  for(const [i,[x,y,z]] of b.entries()){
    assert.ok(Math.abs(x-pos.x-(a[i][2]-pos.z))<1e-5)
    assert.ok(Math.abs(z-pos.z+(a[i][0]-pos.x))<1e-5)
    assert.ok(Math.abs(y-4.1-(a[i][1]-center.y))<1e-5)
  }
  const reverse=sample(fx,{...layer,incoming:()=>({x:0,y:0,z:-7})})
  assert.ok(reverse.length>0&&reverse.every(v=>v[2]<=pos.z))
  sample(fx,{...layer,time:.55})
  assert.deepEqual(sample(fx),[])
  assert.deepEqual(sample(fx,layer),a)
  fx.dispose()
  assert.equal(fx.root.children.length,0)
})

test('力度与速度调节范围，重击和墨色均无强光或整圈覆盖',()=>{
  const fx=new ContactFx()
  const basic=sample(fx,layer)
  const heavy=sample(fx,{...layer,skill:createStrike('heavy')})
  const ink=sample(fx,{...layer,skill:{...layer.skill,expression:{shade:'ink',weight:1.8,amplitude:1}}})
  const reach=(points:number[][])=>Math.max(...points.map(p=>p[2]))
  assert.ok(heavy.length>basic.length&&reach(heavy)>reach(basic))
  assert.ok(ink.some(([, , ,r,g,b,a])=>Math.max(r,g,b)<.02&&a>.7))
  const travel=(z:number)=>sample(fx,{...layer,incoming:()=>({x:0,y:0,z})})
  assert.ok(reach(travel(20))>reach(travel(2)))
  assert.ok(ink.every(([x,y,z,,,,a])=>y<center.y+.2&&z>=pos.z&&Math.hypot(x-pos.x,z-pos.z)<1.5&&a<=1))
  fx.dispose()
})

test('只响应有效主接触，同目标并发不叠加，密集图层固定缓冲',()=>{
  const fx=new ContactFx()
  for(const l of [
    {...layer,contacts:[]},{...layer,contacts:[{...hit,target:-1}]},
    {...layer,contacts:[{...hit,immune:true}]},{...layer,contacts:[{...hit,secondary:true}]},
    {...layer,time:.34},{...layer,time:.8},{...layer,skill:{...layer.skill,impact:false}}
  ])assert.deepEqual(sample(fx,l),[])
  const single=sample(fx,layer)
  assert.deepEqual(sample(fx,layer,layer,{...layer,time:.51}),single)
  const crowded=(n:number)=>sample(fx,{...layer,contacts:Array.from({length:n},(_,i)=>({...hit,target:i+2}))})
  assert.equal(crowded(12).length,crowded(48).length)
  assert.deepEqual(sample(fx,layer),single)
  fx.dispose()
})

test('真实 WASM 飞行、定点与扇形接触及远处落空',async()=>{
  const engine=await createRuntime(await readFile(new URL('../public/runtime.wasm',import.meta.url)))
  const fx=new ContactFx()
  const project=emptyProject()
  const actors=project.actors.slice(0,2)
  const caster=actors[0].pos
  const socket={...caster,y:1.1}
  for(const pattern of ['flight','field','sweep'] as const){
    const skill={...layer.skill,melee:undefined,pattern,target:'enemy' as const,count:1,area:2}
    const aim={...caster,x:caster.x+1.45}
    const frame=engine.sample(skill,[actors[0],{...actors[1],pos:aim}],2,socket,aim)
    const first=frame.contacts.find(c=>c.target===actors[1].id)
    assert.ok(first)
    assert.ok(sample(fx,{skill,center:caster,contacts:frame.contacts,time:first.time+.05}).length)
  }
  const miss=engine.sample(layer.skill,actors,1,socket,actors[1].pos)
  assert.ok(miss.contacts.some(c=>c.target<0))
  assert.deepEqual(sample(fx,{...layer,center:caster,contacts:miss.contacts}),[])
  fx.dispose()
})
