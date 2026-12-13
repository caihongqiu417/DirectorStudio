import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,readdirSync} from 'node:fs'
import {createHash} from 'node:crypto'
import * as T from 'three'
import {createRuntime} from '../../sdk/runtime.js'
import {Session,projectSchema,type Project} from '../../sdk/document.js'
import type {Skill} from '../../sdk/model.js'
import {ArtLayers,type ArtLayer} from './index.js'
import {blank,composition,layered,miss,swapped} from './examples.js'

const engine=await createRuntime(readFileSync(new URL('../../public/runtime.wasm',import.meta.url)))
const inputs=(project:Project,t:number,s=project.skills[0]):ArtLayer=>{
  const {actors,aim}=project
  const center=actors[0].pos
  const yaw=Math.atan2(aim.x-center.x,aim.z-center.z)
  const hand={x:center.x+.54*Math.sin(yaw),y:1.17,z:center.z+.54*Math.cos(yaw)}
  return {skill:s,frame:engine.sample(s,actors,t,hand,aim),hand,time:t,aim,center,yaw}
}
const keys=(art:ArtLayers)=>art.pickables.map(m=>m.userData.part)
function fingerprint(art:ArtLayers){
  const result=createHash('sha256')
  for(const m of art.pickables){
    assert(m instanceof T.Mesh)
    assert(!m.material.depthWrite&&m.material.depthTest)
    const g=m.geometry as T.BufferGeometry
    const a=g.getAttribute('position') as T.InterleavedBufferAttribute
    const index=g.index!.array.subarray(0,g.drawRange.count)
    let max=0
    for(const n of index)max=Math.max(n,max)
    assert(max<a.count)
    const floats=a.data.array.subarray(0,(max+1)*a.data.stride)
    assert(floats.every(Number.isFinite))
    result.update(m.userData.part).update(index as Uint32Array).update(floats as Float32Array)
  }
  return result.digest('hex')
}
test('Session round-trip, exported examples and cancellation',()=>{
  const s=new Session(blank())
  const dir=new URL('./examples/',import.meta.url)
  const files=readdirSync(dir).filter(f=>f.endsWith('.skillproject'))
  assert(files.length>=6)
  for(const file of files){
    const p=projectSchema.parse(JSON.parse(readFileSync(new URL(file,dir),'utf8')))
    s.propose(p)
    s.cancel()
    assert.equal(s.accepted.skills.length,0)
    s.propose(p)
    s.accept()
    assert.deepEqual(s.accepted,p)
    s.undo()
  }
  assert.equal(projectSchema.parse(layered(composition('tide','sweep'))).skills.length,2)
})
test('Absolute seek, arbitrary names, no writes and bounded batch count',()=>{
  const scene=new T.Scene(),art=new ArtLayers(scene)
  for(const style of ['tide','silk'] as const)for(const pattern of ['flight','sweep','field'] as const){
    const p=composition(style,pattern)
    const layer=inputs(p,pattern==='flight'?1.18:.91)
    const before=structuredClone(layer)
    art.update([layer])
    const first=fingerprint(art)
    assert(keys(art).includes('body'))
    assert(art.pickables.length<=5)
    assert.deepEqual(layer,before)
    art.update([inputs(swapped(p),1.4),inputs(p,.6)])
    art.update([])
    assert.deepEqual(keys(art),[])
    assert.equal(art.root.visible,false)
    art.update([{...layer,skill:{...layer.skill,name:'A',id:'x'}}])
    assert.equal(first,fingerprint(art))
    assert(art.pickables.every(m=>m.userData.skillId==='x'))
    art.update([inputs(p,9)])
    assert.deepEqual(keys(art),[])
  }
  art.dispose();art.dispose()
  assert.equal(scene.children.length,0)
})
test('Switches isolate all five parts and preserve per-stage colors',()=>{
  const art=new ArtLayers(new T.Scene()),p=composition('tide','sweep')
  const layer=inputs(p,.90)
  const visible=layer.skill
  const muted={...visible,body:false,tail:false,charge:false,impact:false,status:false}
  art.update([{...layer,skill:muted}])
  assert.deepEqual(keys(art),[])
  for(const key of ['charge','body','tail','impact','status'] as const){
    const part=key==='tail'?'trail':key
    art.update([{...layer,skill:{...muted,[key]:true}}])
    assert.deepEqual(keys(art),[part])
    const color=part==='body'||part==='status'?visible.color:visible.look![part]
    const mesh=art.pickables[0] as T.Mesh<T.BufferGeometry,T.ShaderMaterial>
    assert.equal('#'+mesh.material.uniforms.base.value.getHexString(),color)
  }
  art.dispose()
})
test('Both reads use the same target beat. No flash on miss, delayed echo, or immunity',()=>{
  for(const design of ['tide','silk'] as const){
    const p=composition(design,'sweep')
    const art=new ArtLayers(new T.Scene())
    const first:number[]=[],flashes:number[]=[]
    for(let frame=0;frame<=72;frame++){
      const layer=inputs(p,frame/30)
      art.update([layer])
      if(layer.frame.contacts.some(h=>h.target===7))first.push(frame)
      for(const m of art.pickables){
        if(m.userData.part!=='impact')continue
        const g=(m as T.Mesh).geometry as T.BufferGeometry
        const mode=g.getAttribute('mode')
        // Check only active indices. A large 4-point core marks the contact.
        if(g.index!.array.subarray(0,g.drawRange.count).some(k=>mode.getX(k)===2&&mode.getY(k)>.4))flashes.push(frame)
      }
    }
    assert.equal(first[0],24)
    assert.equal(flashes[0],24)
    assert(flashes.at(-1)!<30)
    for(const t of [.8,.88,1.1,1.33]){
      const missed=inputs(miss(p),t)
      art.update([missed])
      assert(missed.frame.contacts.every(c=>c.target===-1))
      assert(!keys(art).includes('impact')&&!keys(art).includes('status'))
    }
    p.actors[1].immune=true
    const immune=inputs(p,1.18)
    assert(immune.frame.contacts[0].immune)
    art.update([immune])
    assert(!keys(art).includes('impact')&&!keys(art).includes('status'))
    art.dispose()
  }
})
test('Shots, tails, custom shapes, zero travel and parallel layers',()=>{
  const art=new ArtLayers(new T.Scene())
  const p=composition('silk','flight')
  const x=inputs(p,1.2)
  const shot=x.frame.shots[0]
  assert(shot)
  for(const path of ['home','line','return','orbit','arc'] as const){
    const s:Skill={...p.skills[0],path,count:3,interval:.1,shape:'custom',
      form:{count:4,layers:2,symmetry:'spiral',blade:'petal',core:'facet',spin:2,curve:.6,sweep:.23,width:.22,flutter:1}}
    const layer=inputs(p,1.3,s)
    art.update([layer,inputs(composition('tide','field'),1.5)])
    assert.equal(keys(art).filter(k=>k==='body').length,2)
    fingerprint(art)
  }
  x.frame.shots=[{...shot,trail:[shot.pos,shot.pos]}]
  art.update([x]);fingerprint(art)
  x.frame.shots=[{...shot,trail:[{...shot.pos,y:shot.pos.y-.33},shot.pos]}]
  art.update([x]);fingerprint(art)
  const fading=inputs(p,1.78)
  assert(fading.frame.tails?.length)
  art.update([fading])
  assert(keys(art).includes('trail')&&!keys(art).includes('body'))
  art.dispose()
})
test('Release timing, two simultaneous casts and a 32-shot replay',()=>{
  const scene=new T.Scene(),art=new ArtLayers(scene)
  const p=composition('tide','flight')
  const single=inputs(p,1.16)
  const frame=inputs(p,1.16,{...p.skills[0],count:32,interval:0})
  assert.equal(frame.frame.shots.length,32)
  art.update([single])
  const ref=fingerprint(art)
  art.update([frame,inputs(composition('silk','field'),.99)])
  assert(art.pickables.length<=10)
  fingerprint(art)
  art.update([single])
  assert.equal(fingerprint(art),ref)
  let released=0
  art.root.traverse(m=>{
    if(m instanceof T.Mesh)for(const r of [m.geometry,m.material])r.addEventListener('dispose',()=>released++)
  })
  art.dispose()
  assert.equal(released,20)
})
test('A drawn ground footprint follows the candidate through release without competing with Windup',()=>{
  const art=new ArtLayers(new T.Scene()),p=composition('tide','field')
  const s:Skill={...p.skills[0],target:'ground',zone:{x:1.22,y:0,z:-.65},showRange:true,charge:false}
  const preview={...inputs(p,.4,s),includeRange:true}
  const check=(part:string,kind:number)=>{
    const mesh=art.pickables.find(m=>m.userData.part===part) as T.Mesh
    const g=mesh.geometry as T.BufferGeometry
    const attr=g.getAttribute('position')
    const center=new T.Vector3()
    for(let i=0;i<4;i++){
      assert.equal(g.getAttribute('mode').getX(i),kind)
      assert(Math.abs(g.getAttribute('mode').getY(i)-s.area)<1e-6)
      center.add(new T.Vector3().fromBufferAttribute(attr,i))
    }
    center.multiplyScalar(.25)
    assert(Math.hypot(center.x-s.zone!.x,center.z-s.zone!.z)<1e-6)
  }
  art.update([inputs(p,.4,s)])
  assert.deepEqual(keys(art),[])
  art.update([preview])
  check('charge',7)
  art.update([{...preview,skill:{...s,showRange:false}}])
  assert.deepEqual(keys(art),[])
  art.update([{...inputs(p,s.release,s),includeRange:true}])
  assert(!keys(art).includes('charge'))
  check('body',5)
  art.dispose()
})
test('Enlarging a spinning prop leaves the field and other FX identical',()=>{
  const art=new ArtLayers(new T.Scene()),p=composition('silk','field')
  const s:Skill={...p.skills[0],spin:1.5,propScale:1}
  const base=inputs(p,1.23,s)
  art.update([base])
  const first=fingerprint(art)
  const opacity=()=>(art.pickables.find(m=>m.userData.part==='body') as T.Mesh<T.BufferGeometry,T.ShaderMaterial>).material.uniforms.coverage.value
  assert(opacity()<1)
  art.update([{...base,skill:{...s,propScale:1.55}}])
  assert.equal(fingerprint(art),first)
  assert(opacity()<1)
  art.update([{...base,skill:{...s,spin:undefined}}])
  assert.equal(opacity(),1)
  art.dispose()
})
test('Saved field drawing and actual WASM use the same zone. Report footprint overlap at the edge',()=>{
  for(const name of ['field-short','field-boundary']){
    const file=new URL('./examples/'+name+'.skillproject',import.meta.url)
    const p=projectSchema.parse(JSON.parse(readFileSync(file,'utf8')))
    const s=p.skills[0],zone=s.zone!
    const d=(i:number)=>Math.hypot(p.actors[i].pos.x-zone.x,p.actors[i].pos.z-zone.z)
    assert.equal(d(1)>s.area,name==='field-boundary')
    assert(d(1)<s.area+p.actors[1].radius)
    assert(d(2)>s.area+p.actors[2].radius)
    assert.equal(inputs(p,s.release-.01).frame.contacts.length,0)
    const layer=inputs(p,s.release+.01)
    assert.deepEqual(layer.frame.contacts.map(c=>c.target),[p.actors[1].id])
  }
})
