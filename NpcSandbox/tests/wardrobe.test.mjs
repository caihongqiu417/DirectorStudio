import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import * as T from 'three'
import {ensemble} from '../app/ensemble.mjs'
import {castLooks} from '../app/hero/index.mjs'
import {faceWeights} from '../app/hero/facial.mjs'

const four=['azurite','cinnabar','harborWoman','harborMan']
test('山门造型逐类轮换，保留明确选角，海港双人沿用原外观',()=>{
  assert.deepEqual(castLooks([{},{}]),four.slice(0,2))
  assert.deepEqual(castLooks([{},{},{},{}]),four)
  const grouped=['pilot','pilot','scholar','scholar'].map(appearance=>({appearance}))
  assert.deepEqual(castLooks(grouped),['cinnabar','harborMan','azurite','harborWoman'])
  assert.deepEqual(castLooks([{look:'harborMan'},{appearance:'pilot'},{look:'azurite'}]),['harborMan','cinnabar','azurite'])
  assert.deepEqual(castLooks(grouped,false),grouped.map(p=>p.appearance))
})

function tone(hz){
  const pcm=Buffer.alloc(2*800*8)
  for(let i=0;i<pcm.length/2;i++)pcm.writeInt16LE(Math.round(5000*Math.sin(2*Math.PI*i*hz/24000)),2*i)
  return {frame:20,frames:8,pcm:pcm.toString('base64')}
}
test('等响不同频谱改变唇形，停顿和旁听者不随声音张嘴',()=>{
  const p={jaw:.65,smile:0,brow:.3,blink:.1}
  const say=(cue,options={})=>faceWeights({...p,...options},cue,23,30,true,'azurite')
  const low=tone(280),high=tone(3600)
  assert.ok(say(low).LipRound>.5)
  assert.ok(say(high).LipRound<0)
  assert.ok(say(high).Fcl_MTH_A<say(low).Fcl_MTH_A)
  assert.equal(say(low,{jaw:0}).LipRound,0)
  assert.equal(faceWeights(p,low,23,30,false,'harborMan').LipRound,0)
  assert.equal(say(low,{blink:1}).Fcl_EYE_Close,1)
})

// Use packaged skeletons, morphs and PCM. No browser or GPU is needed for
// CPU skinning. Only image decoding and the URL transport are stand-ins.
const read=path=>readFileSync(new URL('..'+path,import.meta.url))
async function load(t,scene){
  const saved={self:globalThis.self,createImageBitmap:globalThis.createImageBitmap,ProgressEvent:globalThis.ProgressEvent}
  t.after(()=>Object.assign(globalThis,saved))
  globalThis.self=globalThis
  globalThis.createImageBitmap=async()=>({width:1,height:1,close(){}})
  globalThis.ProgressEvent??=class {}
  const native=globalThis.fetch
  t.mock.method(globalThis,'fetch',async url=>url==='/app/humans/conversation.json'?new Response(read(url)):native(url))
  const urls=[]
  t.mock.method(T.DefaultLoadingManager,'resolveURL',path=>{
    if(path.startsWith('blob:'))return path
    assert.match(path,/^\/app\/(hero|humans)\/\w+\.glb$/)
    const url=URL.createObjectURL(new Blob([read(path)]))
    urls.push(url)
    return url
  })
  try{return await ensemble(scene,null,true)}
  finally{for(const url of urls)URL.revokeObjectURL(url)}
}
test('真实四人骨架独立换装、开合口和跳帧，换回三人或两人隐藏余角',async t=>{
  const scene=new T.Scene(),place=await load(t,scene)
  const source=JSON.parse(read('/examples/afterbell.take.json'))
  const cue=source.cues.find(c=>c.pcm&&c.text)
  const cast=four.map((look,i)=>({id:'abcd'[i],look}))
  const take={preview:'hero',cast,fps:source.fps,cues:[{...cue,frame:0,actor:'a',target:'b'}]}
  const sample=f=>place(take,f,1,take.cues[0],f/take.fps,cue.frames/take.fps).map(a=>a.person)
  const people=sample(6)
  assert.deepEqual(people.map(p=>p.look),four)
  assert.equal(new Set(people.map(p=>p.bones.head)).size,4)
  for(const [i,key] of ['Azurite','Cinnabar','ArchiveSkirt','RidingCoat0'].entries()){
    const {body,bones}=people[i]
    assert.ok(body.visible&&body.getObjectByName(key).isSkinnedMesh)
    assert.ok(body.getObjectByName('FaceBody').skeleton.bones.includes(bones.head))
  }
  const faces=people.map(p=>p.body.getObjectByName('FaceBody'))
  const [a,b,c,d]=faces
  assert.ok(a.geometry.index.count<c.geometry.index.count&&b.geometry.index.count<d.geometry.index.count)
  assert.ok(a.morphTargetInfluences[a.morphTargetDictionary.Fcl_MTH_A]>.08)
  for(const actor of [b,c,d])assert.equal(actor.morphTargetInfluences[actor.morphTargetDictionary.Fcl_MTH_A],0)
  const point=(face,index)=>face.getVertexPosition(index,new T.Vector3()).applyMatrix4(face.matrixWorld)
  const lips=()=>faces.map(face=>point(face,557).toArray())
  const start=lips()
  assert.ok(start.flat().every(Number.isFinite))
  sample(19)
  assert.notDeepEqual(lips(),start)
  sample(6)
  assert.deepEqual(lips(),start)
  // The two source meshes share the same upper/lower lip centre vertices.
  // Give each the very same voice sample. Measure the skinned pair in metres.
  for(const [i,actor] of cast.entries()){
    take.cues[0]={...take.cues[0],actor:actor.id,target:cast[(i+1)%cast.length].id}
    sample(6)
    const gap=face=>point(face,550).distanceTo(point(face,557))
    for(const [j,face] of faces.entries()){
      const d=gap(face)
      assert.ok(i===j?d>.004&&d<.016:d<.002,`${four[j]} ${d} m`)
    }
  }
  take.cues[0]={...take.cues[0],actor:'a',target:'b'}
  take.cast=cast.slice(0,3)
  assert.equal(sample(6).length,3)
  assert.equal(people[3].body.visible,false)
  take.cast=cast.slice(0,2).map(({id})=>({id}))
  assert.deepEqual(sample(6).map(p=>p.look),four.slice(0,2))
  assert.equal(people[2].shadow.visible,false)
})
