import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import * as T from 'three'
import {EffectLights,Effects} from '../vfx/index.js'
import {createForm,findForm,formLibrary} from '../vfx/generator.js'
import {createSkill} from '../sdk/document.js'
import type {Entity, Frame} from '../sdk/model.js'
const s=createSkill('独立视觉测试','vfx')
const mount={x:0,y:1,z:0},aim={x:0,y:0,z:6}
const still={x:0,y:0,z:0}
const entity:Entity={pos:{x:1,y:0,z:2},id:1,team:1,immune:false,velocity:still,radius:.36,height:1.9}
const empty:Frame={shots:[],contacts:[],statuses:[]}
const shot={id:0,target:1,pos:{x:0,y:1,z:2},progress:.6,trail:[mount,{x:0,y:1.4,z:1},{x:0,y:1,z:2}]}
const flying={...empty,shots:[shot]}
const hit:Frame={
  shots:[],contacts:[{pos:shot.pos,shot:0,time:1.5,target:1,immune:false}],
  statuses:[{target:1,effect:'freeze',stacks:2,start:1.5,end:3.2,active:true}]
}

function geometry(f:Effects){
  const snapshot:Record<string,Float32Array>={}
  for(const child of f.root.children){
    if(!child.visible)continue
    const g=(child as T.Mesh).geometry
    const raw=g.getAttribute('position') as T.InterleavedBufferAttribute
    const count=g.drawRange.count
    const indices=g.index!.array.subarray(0,count)
    assert.ok(count%3===0&&count>0)
    let n=0
    for(const i of indices)n=Math.max(n,i+1)
    assert.ok(n<=raw.count)
    const vertices=raw.data.array.slice(0,n*raw.data.stride) as Float32Array
    assert.ok(vertices.every(Number.isFinite))
    snapshot[child.name]=vertices
  }
  return snapshot
}

test('多种形态和密度回拖后逐顶点复现，历史轨迹与主体分离',()=>{
  const fx=new Effects()
  for(const shape of ['wing','crystal','orb','ring'] as const){
    const skill={...s,shape}
    fx.sample(skill,flying,[],1.1,mount,aim)
    const baseline=geometry(fx)
    assert.ok(baseline['VFX/body/surface']&&baseline['VFX/trail/ribbon'])
    fx.sample({...skill,density:2},hit,[entity],1.79,mount,aim)
    assert.ok(geometry(fx)['VFX/status/surface'])
    fx.sample(skill,{...empty,tails:[shot]},[],1.57,mount,aim)
    const after=geometry(fx)
    assert.ok(after['VFX/trail/ribbon']&&!after['VFX/body/surface'])
    fx.sample(skill,flying,[],1.1,mount,aim)
    assert.deepEqual(geometry(fx),baseline)
  }
  fx.dispose()
  assert.equal(fx.root.children.length,0)
})

test('零位移、垂直轨迹、命中免疫、状态过期与可见性',()=>{
  const fx=new Effects()
  fx.sample(s,empty,[],.55,mount,aim)
  assert.ok(geometry(fx)['VFX/charge/surface'])
  for(const trail of [[mount,mount],[mount,{...mount,y:3}]]){
    fx.sample(s,{...empty,shots:[{...shot,pos:trail[1],trail}]},[],1.1,mount,aim)
    assert.ok(geometry(fx)['VFX/body/surface'])
  }
  fx.sample(s,{...empty,contacts:[{...hit.contacts[0],immune:true}]},[],1.6,mount,aim)
  assert.ok(geometry(fx)['VFX/impact/ribbon'])
  fx.sample(s,hit,[entity],3.25,mount,aim)
  assert.deepEqual(geometry(fx),{})
  fx.sample({...s,body:false,tail:false},flying,[],1.1,mount,aim)
  assert.deepEqual(geometry(fx),{})
  const ray=new T.Raycaster(new T.Vector3(0,1,4),new T.Vector3(0,0,-1))
  assert.equal(ray.intersectObject(fx.root).length,0)
  fx.dispose()
})

test('32 个飞行体共享批次，状态特效跟随移动角色',()=>{
  const fx=new Effects()
  const frame={...empty,shots:Array.from({length:32},(_,id)=>({...shot,id}))}
  fx.sample({...s,density:2,shape:'orb'},frame,[entity],1.2,mount,aim)
  assert.ok(Object.keys(geometry(fx)).length<=6)
  fx.sample(s,hit,[entity],1.95,mount,aim)
  const data=geometry(fx)['VFX/status/surface']
  fx.sample(s,hit,[{...entity,pos:{...entity.pos,x:4}}],1.95,mount,aim)
  const moved=geometry(fx)['VFX/status/surface']
  assert.equal(data.length,moved.length)
  for(let i=0;i<moved.length;i+=9)assert.ok(Math.abs(moved[i]-data[i]-3)<.00001)
  fx.dispose()
})

test('以结构参数检索，未命中则生成。手调、改名和重开互不污染',()=>{
  for(const entry of formLibrary){
    const found=findForm(entry.form)!
    assert.deepEqual(found,entry.form)
    found.width=.031
    assert.notEqual(entry.form.width,found.width)
  }
  const query={blade:'plate',symmetry:'pair',core:'facet',layers:3,count:4,curve:-.42,spin:0} as const
  assert.equal(findForm(query),undefined)
  const form=createForm(query)
  assert.equal(form.count,4)
  assert.equal(form.curve,-.42)
  assert.equal(form.spin,0)
  assert.equal(form.layers,3)
  const skill={...s,shape:'custom',form} as const
  const fx=new Effects()
  fx.sample(skill,flying,[],1.2,mount,aim)
  const first=geometry(fx)
  fx.sample({...skill,form:{...form,curve:.55}},flying,[],1.2,mount,aim)
  const next=geometry(fx)
  assert.notDeepEqual(first['VFX/body/surface'],next['VFX/body/surface'])
  assert.deepEqual(first['VFX/trail/ribbon'],next['VFX/trail/ribbon'])
  fx.sample({...JSON.parse(JSON.stringify(skill)),name:'新命名'},flying,[],1.2,mount,aim)
  assert.deepEqual(geometry(fx),first)
  fx.dispose()
})

test('三种排列、四种叶片与三种核心可交叉生成，极限参数有界',()=>{
  const fx=new Effects()
  for(const symmetry of ['pair','radial','spiral'] as const)
    for(const blade of ['feather','petal','plate','spike'] as const)
      for(const core of ['facet','sphere','empty'] as const){
        const form=createForm({symmetry,blade,core,curve:-1,sweep:1,count:12,layers:4,width:.6,spin:-6,flutter:6})
        fx.sample({...s,shape:'custom',form},flying,[],1.26,mount,aim)
        const vertices=geometry(fx)['VFX/body/surface']
        assert.ok(vertices.length>0)
        for(let n=0;n<vertices.length;n+=9){
          const p=new T.Vector3().fromArray(vertices,n)
          assert.ok(p.distanceTo(shot.pos)<s.size*1.5)
        }
      }
  fx.dispose()
})

test('带状网格的实际末端接到飞行体中心，侧丝也无脱离',()=>{
  const fx=new Effects()
  for(const trajectory of [shot.trail,[mount,{x:0,y:2,z:0},shot.pos],[mount,{x:3,y:-1,z:2},shot.pos]]){
    fx.sample(s,{...empty,shots:[{...shot,trail:trajectory}]},[],1.3,mount,aim)
    const data=geometry(fx)['VFX/trail/ribbon']
    let endCount=0
    for(let i=0;i<data.length;i+=18){
      if(data[i+3]!==1)continue
      const center=new T.Vector3().fromArray(data,i).lerp(new T.Vector3().fromArray(data,i+9),.5)
      assert.ok(center.distanceTo(shot.pos)<1e-6)
      endCount++
    }
    assert.equal(endCount,6)
  }
  fx.dispose()
})

test('扩散反馈不会覆盖主接触中心，同时命中的效果批次有上限',()=>{
  const fx=new Effects()
  const primary={pos:shot.pos,shot:1,target:9,immune:false,time:1.5,secondary:false}
  const secondary={...primary,pos:entity.pos,target:1,secondary:true}
  const single={...empty,contacts:[secondary,primary]}
  fx.sample(s,single,[entity],1.58,mount,aim)
  const expected=geometry(fx)['VFX/impact/ribbon']
  const contacts=Array.from({length:32},(_,id)=>single.contacts.map(c=>({...c,shot:id}))).flat()
  fx.sample(s,{...single,contacts},[entity],1.58,mount,aim)
  assert.equal(geometry(fx)['VFX/impact/ribbon'].length,expected.length)
  assert.equal(contacts.length,64)
  fx.sample(s,{...single,contacts:[secondary]},[entity],1.58,mount,aim)
  assert.ok(geometry(fx)['VFX/impact/ribbon'].length<expected.length*.25)
  fx.dispose()
})

test('独立主色只影响指定图层，取消设置恢复技能主色',()=>{
  const fx=new Effects(),look={charge:'#ff2a88',trail:'#94ebaa',impact:'#8374ff'}
  const combined={...hit,...flying,contacts:[{...hit.contacts[0],time:.61}]}
  for(const skill of [{...s,look},s]){
    fx.sample(skill,combined,[entity],.75,mount,aim)
    for(const child of fx.root.children){
      if(!child.visible)continue
      const part=child.userData.part as keyof typeof look
      const {uniforms}=((child as T.Mesh).material as T.ShaderMaterial)
      assert.equal('#'+uniforms.tint.value.getHexString(),skill.look?.[part]??skill.color)
      assert.equal('#'+uniforms.accent.value.getHexString(),skill.accent)
    }
  }
  fx.dispose()
})

test('四种命中形态各自可重采样，旧工程沿用原绽放',()=>{
  const fx=new Effects()
  const unique=new Set<number>()
  fx.sample(s,hit,[entity],1.75,mount,aim)
  const old=geometry(fx)
  for(const burst of ['bloom','wave','spiral','shards'] as const){
    const skill={...s,look:{burst}}
    fx.sample(skill,hit,[entity],1.75,mount,aim)
    const snapshot=geometry(fx)
    if(burst==='bloom')assert.deepEqual(snapshot,old)
    unique.add(snapshot['VFX/impact/ribbon'].length)
    for(const t of [1.5,1.501,1.84,2.281,2.46]){
      fx.sample(skill,hit,[entity],t,mount,aim)
      geometry(fx)
    }
    fx.sample(skill,hit,[entity],1.75,mount,aim)
    assert.deepEqual(geometry(fx),snapshot)
  }
  assert.equal(unique.size,4)
  fx.dispose()
})

test('联动共用灯光池，保持灯数、总能量和回拖一致性',()=>{
  const base=new Effects(),other=new Effects(),lights=new EffectLights()
  const pool=lights.root.children as T.PointLight[]
  const sources=pool.map(l=>l.uuid)
  assert.equal(pool.length,3)
  assert.ok(pool.every(l=>l.isPointLight&&l.visible&&!l.castShadow))
  const skill={...s,look:{charge:'#ff2a88',impact:'#8374ff'}}
  base.sample(skill,empty,[],.71,mount,aim)
  lights.sample(base)
  assert.ok(pool[0].intensity>0)
  assert.equal(pool[0].color.getHexString(),'ff2a88')
  const positions=pool.map(l=>l.position.clone())
  const many={...hit,shots:Array.from({length:32},(_,id)=>({...shot,id}))}
  other.sample({...skill,size:1.4,glow:2},many,[entity],1.51,mount,aim)
  lights.sample(base,Array(16).fill(other))
  assert.deepEqual(pool.map(l=>l.uuid),sources)
  assert.ok(pool.every(l=>l.intensity>0&&Number.isFinite(l.intensity)))
  assert.equal(pool[2].color.getHexString(),'8374ff')
  assert.ok(pool[1].position.distanceTo(shot.pos)<1e-6)
  assert.ok(pool.reduce((n,l)=>n+l.intensity,0)<=5.50001)
  other.root.visible=false
  lights.sample(base,[other])
  assert.deepEqual(pool.map(l=>l.position),positions)
  base.sample({...skill,glow:0},many,[entity],1.51,mount,aim)
  lights.sample(base,[other])
  assert.ok(pool.every(l=>l.visible&&l.intensity===0))
  base.dispose()
  other.dispose()
  lights.dispose()
})
