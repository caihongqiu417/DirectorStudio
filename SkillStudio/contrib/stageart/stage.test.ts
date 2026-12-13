import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {readFileSync} from 'node:fs'
import * as T from 'three'
import {projectSchema,Session} from '../../sdk/document.js'
import {createStage} from './index.js'
import {contactField} from './stone.js'

test('stage lifecycle, ownership, geometry and shared surface',()=>{
  const scene=new T.Scene(),other=new T.Group()
  const bg=new T.Color(0x15132d),fog=new T.FogExp2(0x110e3d,.01)
  scene.add(other)
  scene.background=bg;scene.fog=fog
  const start=performance.now()
  const stage=createStage(scene)
  const elapsedMs=performance.now()-start
  const root=scene.getObjectByName('栖霞台')!
  let meshes=0,tris=0,geometry=0,materials=0,bytes=0,shadow=0
  root.traverse(o=>{
    if(o instanceof T.DirectionalLight&&o.castShadow)shadow++
    if(!(o instanceof T.Mesh))return
    meshes++
    const g:T.BufferGeometry=o.geometry
    const position=g.getAttribute('position')
    const count=g.index?.count??position.count
    assert.equal(count%3,0)
    tris+=count/3
    for(const v of Object.values(g.attributes)){
      assert(v.array.every(Number.isFinite))
      bytes+=v.array.byteLength
    }
    if(g.index){
      assert(g.index.array.every(v=>v<position.count))
      bytes+=g.index.array.byteLength
    }
    g.addEventListener('dispose',()=>geometry++)
    o.material.addEventListener('dispose',()=>materials++)
  })
  assert.equal(shadow,1)
  console.log({meshes,tris,bytes,elapsedMs})
  const deck=scene.getObjectByName('青石') as T.Mesh
  assert(deck.receiveShadow)
  deck.updateWorldMatrix(true,true)
  const ray=new T.Raycaster()
  let low=1
  for(let i=0;i<129;i++){
    const r=i/128*8.7
    ray.set(new T.Vector3(r*Math.sin(2.4*i),1,r*Math.cos(2.4*i)),new T.Vector3(0,-1,0))
    const hit=ray.intersectObject(deck,true)[0]
    assert(hit&&hit.point.y<=.000001)
    low=Math.min(low,hit.point.y)
  }
  assert(low>=-.031)
  console.log({lowestSampleMetres:low})
  stage.sample(2.3);stage.update(0);stage.sample(2.3)
  assert.deepEqual(other.position.toArray(),[0,0,0])
  stage.dispose();stage.dispose()
  assert.equal(geometry,meshes);assert.equal(materials,meshes)
  assert.equal(scene.background,bg);assert.equal(scene.fog,fog)
  assert.deepEqual(scene.children,[other])
  const again=createStage(scene)
  const next=new T.Color(0x223344)
  scene.background=next;scene.fog=null
  again.dispose()
  assert.equal(scene.background,next);assert.equal(scene.fog,null)
})

test('contact pigment follows posed joints and clears when jumping or removed',()=>{
  const s=new T.Scene(),a=new T.Group(),foot=new T.Bone()
  a.userData.entity=81
  foot.name='foot_l'
  a.add(foot);s.add(a)
  const {map,update}=contactField()
  function sample(x:number,y:number){
    foot.position.set(x,y,0)
    s.updateMatrixWorld(true);update(s)
    return (map.image.data as Uint8Array).slice()
  }
  const floor=sample(-3,.07)
  assert(floor.some(x=>x>110))
  const lifted=sample(-3,.51)
  assert(lifted.every(v=>v===0))
  const moved=sample(3,.07)
  assert(moved.some(x=>x>110))
  assert(moved.every((v,i)=>!v||!floor[i]))
  assert.deepEqual(floor,sample(-3,.07))
  s.remove(a)
  assert(sample(-3,.07).every(v=>v===0))
  map.dispose()
})

test('studies open as ordinary projects and scene edits cancel cleanly',()=>{
  for(const file of ['court','swap','light','heavy','layers','miss']){
    const p=projectSchema.parse(JSON.parse(readFileSync(new URL(file+'.skillproject',import.meta.url),'utf8')))
    assert.equal(p.fps,30);assert.equal(p.scene,'court')
    assert.deepEqual(p.actors.map(a=>a.rig).sort(),['astral','ember','ranger'])
    const session=new Session(p)
    session.propose({...p,scene:'dusk'})
    assert.equal(session.current.scene,'dusk')
    session.cancel()
    assert.deepEqual(session.accepted,p)
  }
})
