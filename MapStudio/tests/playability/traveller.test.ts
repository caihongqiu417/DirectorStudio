import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { Box3, SkinnedMesh, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { blank, compile, Session, type XYZ } from '../../sdk/index.js'
import { box } from '../navigation-cases.js'
import { createWalkPlayback, makeTraveller } from '../../app/playability/traveller.js'

test('直走接触后停住。绕过同一物件后停在终点。',()=>{
  const session = new Session(blank())
  const preview = session.propose([{op:'insert',node:box('post',[0,0],2,2)}])
  const site = compile(session.approve(preview.id))
  const from:XYZ = [-3,0,0], to:XYZ = [3,0,0]
  for (const fps of [10,24,60]) {
    const blocked = createWalkPlayback(site,[from,to])
    let total = 0
    for (let frame=0;frame<5*fps;frame++) total += blocked.step(1/fps).moved
    const stopped = blocked.state
    assert.equal(stopped.status,'blocked')
    assert.ok(stopped.feet[0]<=-1.28 && stopped.feet[0]>-1.31)
    assert.equal(stopped.feet[2],0)
    assert.ok(Math.abs(total-(stopped.feet[0]-from[0]))<1e-6)
    assert.deepEqual(blocked.step(1),stopped)
    const detour = createWalkPlayback(site,[from,from,[-3,0,2],[3,0,2],to])
    let distance = 0
    for (let frame=0;frame<8*fps;frame++) distance += detour.step(1/fps).moved
    assert.equal(detour.state.status,'arrived')
    assert.ok(Math.hypot(detour.state.feet[0]-3,detour.state.feet[2])<1e-6)
    assert.ok(Math.abs(distance-10)<1e-6)
    assert.deepEqual(detour.step(1),detour.state)
  }
})

test('保留竖向碰撞和世界边界，只有水平坐标相同不能到达另一层',()=>{
  const site = compile(blank())
  const end = site.world.terrain.span/2
  const vertical = createWalkPlayback(site,[[0,0,0],[0,4,0]])
  assert.equal(vertical.step(1).status,'blocked')
  assert.deepEqual(vertical.state.feet,[0,0,0])
  const outward = createWalkPlayback(site,[[end-1,0,0],[end+4,0,0]])
  assert.equal(outward.step(2).status,'blocked')
  assert.ok(outward.state.feet[0]<=end-.28)
})

test('复用原骨骼。按真实距离驱动步态，支撑鞋底落在实际足点高度。',async t=>{
  const raw=await readFile(new URL('../../../SkillStudio/public/actors/ranger.glb',import.meta.url))
  const length=raw.readUInt32LE(12)
  const doc=JSON.parse(raw.toString('utf8',20,20+length))
  // Browser tests use real WebP textures. Node only samples geometry and animation.
  doc.materials=doc.materials.map(()=>({}))
  raw.write(JSON.stringify(doc).padEnd(length,' '),20,length)
  const file=await new GLTFLoader().parseAsync(Uint8Array.from(raw).buffer,'')
  const loader=t.mock.method(GLTFLoader.prototype,'loadAsync',async()=>file)
  const actor=makeTraveller(),second=makeTraveller()
  try {
    await Promise.all([actor.ready,second.ready])
    assert.equal(loader.mock.callCount(),1)
    const model = actor.root.children[0]
    const toe=model.getObjectByName('ball_l')!,other=second.root.getObjectByName('ball_l')!
    assert.ok(toe && other && toe!==other)
    const shoes=model.getObjectByName('Ranger_Feet') as SkinnedMesh
    const stride=1.375*model.scale.y, height=2
    let maxSoleError=0,maxDrift=0
    const testCycles=2
    const sample=new Vector3(), planted=new Vector3()
    for(let i=0;i<=40*testCycles;i++){
      actor.pose([0,height,stride*i/40],0,i===0?0:stride/40,1/30)
      if(i<46||i>54) continue
      let floor=Infinity
      for(let vertex=0;vertex<shoes.geometry.getAttribute('position').count;vertex++){
        if(shoes.geometry.getAttribute('position').getX(vertex)<=0) continue
        floor=Math.min(floor,shoes.getVertexPosition(vertex,sample).applyMatrix4(shoes.matrixWorld).y)
      }
      maxSoleError=Math.max(maxSoleError,Math.abs(height-floor))
      const at=toe.getWorldPosition(sample).setY(0)
      if(i===46) planted.copy(at)
      maxDrift=Math.max(maxDrift,planted.distanceTo(at))
    }
    const size = new Box3().setFromObject(actor.root,true).getSize(sample).y
    assert.ok(maxSoleError<.005,'接触鞋底误差 '+maxSoleError)
    assert.ok(maxDrift<.035,'支撑前掌漂移 '+maxDrift)
    assert.ok(size>1.60&&size<1.85,'步态实际身高 '+size)
    console.log({maxSoleError,maxDrift,height:size})
  } finally { actor.dispose();second.dispose() }
})
