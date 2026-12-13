import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { unzipSync } from 'fflate'
import { loadScene, sampleScene, makeLayer, createSystem, surfaceQuery, suggestAnchor, worldPoint,
  hostPose, worldNormal, bindHost, unityLayout, rigidInputs, sceneJSON, replay } from './index.mjs'
import { pose, unityEuler } from './space.mjs'
import { director } from './director.mjs'
import { decodeMesh } from './mesh.mjs'

const fixture=path=>fileURLToPath(new URL('../../../'+path,import.meta.url))
const take=type=>fixture('Tools/Verification/PropRecast/'+type+'·双人交接.directorpack')
const close=(a,b,epsilon=1e-7)=>assert.ok(Math.hypot(...a.map((x,i)=>x-b[i]))<epsilon,JSON.stringify([a,b]))
const integration={skip:!existsSync(take('青釉杯'))&&'Requires DirectorStudio PropRecast fixtures'}
const root=integration.skip?null:await loadScene(take('青釉杯'))
const original=root?.bodies[0]

test('two reflections, centimetres, turns, nonuniform inverse transpose',()=>{
  const t=pose([1,2,-3],unityEuler([0,90,0]),[2,3,4])
  close(worldPoint(t,[0,0,1]),[-3,2,-3])
  close(worldNormal(t,[1,1,0]),[0,2/Math.sqrt(13),3/Math.sqrt(13)])
  close(hostPose('unreal',t,true).position,[100,-300,200])
  close(hostPose('unity',t,true).position,[-1,2,-3])
  for (const h of ['unity','unreal']) {
    const out=hostPose(h,hostPose(h,t,true))
    for(const k of ['position','rotation','scale']) close(out[k],t[k])
  }
  assert.throws(()=>hostPose('unreal',{...t,rotation:[0,0,0,0]}))
})

test('director motion uses authored revolutions, Bezier handles, hold and bake precedence',async()=>{
  const doc={props:[{id:'object',asset:'data',motion:[
    {frame:0,curve:'Bezier',outHandle:[1,0,0]},
    {frame:8,rotation:[0,360,0],position:[4,0,0],inHandle:[0,1,0],curve:'Hold'},
    {frame:12,position:[8,0,0]}],physics:{enabled:true},
    bake:{start:14,fixedScale:true,startScale:[2,2,2],poses:[{position:[-1,2,3],rotation:[0,0,0,1]}]}}],
    fps:30,duration:20}
  const scene={revision:'test',bodies:[],events:[],warnings:[],interactions:[],markers:[]}
  await director(scene,doc)
  scene.bodies[0].surfaces=[]
  const body=tick=>sampleScene(scene,tick).bodies[0]
  close(body(4).position,[-2.375,.375,0])
  close(worldPoint(body(4),[0,0,1]),[-2.375,.375,-1])
  close(body(11).position,[-4,0,0])
  close(body(12).position,[-8,0,0])
  close(body(19).position,[1,2,3])
  close(body(14).scale,[2,2,2])
  assert.throws(()=>body(20))
})

test('named palm sockets, exclusive release boundary, stale layers, independent snapshots',integration,async()=>{
  const layer=makeLayer(root,[{id:original.id,mass:1.2,material:{friction:.75,restitution:.08},
    anchors:[{id:'extra',local:[.1,0,0]}],proxies:[{kind:'sphere',local:[.1,0,0],size:[1,1,1]}]}])
  const a=createSystem({scene:root,layer}),b=createSystem({scene:root})
  const input={tick:17,bodies:[],actors:[],events:[]}
  const value=a.step(input)
  const snap=JSON.parse(JSON.stringify(a.snapshot()))
  assert.equal(rigidInputs(value).bodies[0].shapes[0].radius,.5)
  assert.equal(value.bodies[0].material.friction,.75)
  value.bodies[0].anchors[0].local[0]=77
  assert.notEqual(a.step(input).bodies[0].anchors[0].local[0],77)
  assert.equal(b.snapshot().tick,null)
  assert.throws(()=>b.restore(snap))
  a.restore(snap)
  assert.equal(b.step(input).bodies[0].anchors.length,2)
  assert.deepEqual(input,{tick:17,bodies:[],actors:[],events:[]})
  const other=await loadScene(take('罗盘'))
  assert.throws(()=>sampleScene(other,24,layer))
  for(const edit of [{mass:-1},{material:{friction:NaN}},{unknown:1},{proxies:[{kind:'box',local:[0,0,0],size:[1,0,2]}]}])
    assert.throws(()=>makeLayer(root,[{id:original.id,...edit}]))
  const source=await loadScene(fixture('Assets/StreamingAssets/Examples/TwoHands.director'))
  assert.equal(sampleScene(source,48).channels.scene.interactions.length,1)
  assert.equal(sampleScene(source,49).channels.scene.interactions.length,0)
  assert.equal(sampleScene(source,15).channels.scene.interactions[0].kind,'handoff')
})

test('nearest point and ray agree after mirrored scale, independent JSON replay',integration,()=>{
  const s=JSON.parse(sceneJSON(root))
  const live=[{id:original.id,position:[2,3,4],rotation:unityEuler([10,17,9]),scale:[-2,1,.5]}]
  const body=sampleScene(s,24,undefined,live).bodies[0]
  const a=body.anchors[0], origin=a.position.map((v,i)=>v+.015*a.worldNormal[i])
  const hit=surfaceQuery(s,body,{point:origin,direction:a.worldNormal.map(x=>-x)})
  assert.ok(hit.distance<.0151)
  assert.equal(surfaceQuery(s,body,{point:origin,direction:a.worldNormal,maxDistance:.002}),null)
  const candidate=suggestAnchor(s,body,a.id,{point:origin})
  close(worldPoint(body,candidate.anchor.local),candidate.witness.point)
  close(worldNormal(body,candidate.anchor.normal),candidate.witness.normal)
  const p=s.meshes[body.geometry].primitives[hit.primitive]
  const xyz=[0,1,2].map(i=>hit.barycentric.reduce((acc,x,j)=>acc+x*p.positions[3*p.indices[hit.face*3+j]+i],0))
  close(worldPoint(body,xyz),hit.point)
  assert.equal([...replay(s,{start:24,end:26})].length,3)
})

test('Unity parent hierarchy and 64-bit identifiers',()=>{
  const text='--- !u!4 &9007199254740993\nTransform:\n  m_GameObject: {fileID: 20}\n  m_Father: {fileID: 0}\n'+
    '  m_LocalPosition: {x: 1, y: 2, z: 3}\n  m_LocalRotation: {x: 0, y: 0, z: 0, w: 1}\n  m_LocalScale: {x: 2, y: 2, z: 2}\n'+
    '--- !u!4 &9007199254740992\nTransform:\n  m_GameObject: {fileID: 21}\n  m_Father: {fileID: 9007199254740993}\n'+
    '  m_LocalPosition: {x: 1, y: 0, z: 0}\n  m_LocalRotation: {x: 0, y: 0, z: 0, w: 1}\n  m_LocalScale: {x: 1, y: 1, z: 1}\n'+
    '--- !u!114 &24\nMonoBehaviour:\n  m_GameObject: {fileID: 21}\n  m_EditorClassIdentifier: Assembly-CSharp::Zaojing.ZaojingItem\n'+
    "  id: '@marker:sample'\n  sourceId: sample\n  kind: marker\n  meshSha256: \n  collision: \n"
  const record=unityLayout(text).records[0]
  close(record.position,[3,2,3])
  assert.equal(record.id,'@marker:sample')
})

test('UE tag, mesh path, group of world obstacles follows changed host only once',integration,()=>{
  const raw={...original,source:{id:'s'},track:null,...pose([3,0,0]),proxies:[
    {id:'offset',position:[4,0,0],rotation:[0,0,0,1],size:[2,1,2],kind:'box'}]}
  const input={...root,source:{kind:'exchange'},bodies:[raw]}
  const record={id:raw.id,sourceId:'s',asset:'/Game/M_'+raw.geometry.slice(0,16)+'/A',profile:'BlockAll',
    ...hostPose('unreal',pose([1,0,1],unityEuler([0,90,0])),true)}
  const host={host:'unreal',format:'cine/host@1',records:[record]}
  const body=sampleScene(bindHost(input,host)).bodies[0]
  close(body.proxies[0].position,[1,0,2])
  const actual=rigidInputs({bodies:[body]}).bodies[0].shapes[0]
  close(actual.offset,[1,0,0])
  assert.throws(()=>bindHost(input,{...host,records:[record,record]}))
  assert.throws(()=>bindHost(input,{...host,records:[{...record,asset:'unknown'}]}))
  assert.throws(()=>bindHost(input,{...host,records:[{...record,scale:[2,1,1]}]}))
})

test('invalid GLB chunks fail closed',integration,async()=>{
  const bytes=Object.entries(unzipSync(await readFile(take('罗盘')))).find(([n])=>n.endsWith('.glb'))[1]
  assert.throws(()=>decodeMesh(bytes.subarray(0,-1),'bad'))
  bytes.fill(0,12,20)
  assert.throws(()=>decodeMesh(bytes,'bad'))
})
