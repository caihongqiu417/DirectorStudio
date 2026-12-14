import {test} from 'node:test'
import assert from 'node:assert/strict'
import {zipSync,unzipSync} from 'fflate'
import {BoxGeometry,Quaternion,Euler} from 'three'
import {fromPackage,savePackage} from './browser.mjs'
import {readPack,sha,bytesOf,exportCopy,patchDocument,asEuler} from './pack.mjs'
import {choices,choose,track} from './model.mjs'
import {createTake,createSession} from '../../index.mjs'
import {bake} from '../studio/bake.mjs'
import R from '@dimforge/rapier3d-compat'
import {renderStage} from './landing/runtime.mjs'

// Generate a fresh mesh and archive in memory. No artist files or local
// installation of the player are needed to run these checks.
const xyz=(x,y,z)=>({x,y,z})
const pose=(tick,id='item')=>({id,tick,position:[.4,.6,.2],rotation:[0,0,0,1],scale:[1,1,1]})
function box(){
  const points=new BoxGeometry(.2,.3,.4).toNonIndexed().getAttribute('position')
  const bin=new Uint8Array(points.array.buffer)
  const data=bytesOf({asset:{version:'2.0'},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0}],
    meshes:[{primitives:[{attributes:{POSITION:0}}]}],buffers:[{byteLength:bin.length}],
    bufferViews:[{buffer:0,byteLength:bin.length}],accessors:[{bufferView:0,componentType:5126,
      type:'VEC3',count:points.count,min:[-.1,-.15,-.2],max:[.1,.15,.2]}]})
  const size=(data.length+3)&~3,bytes=new Uint8Array(28+size+bin.length)
  const words=new DataView(bytes.buffer)
  ;[0x46546c67,2,bytes.length,size,0x4e4f534a].forEach((n,i)=>words.setUint32(4*i,n,true))
  bytes.fill(32,20,20+size)
  bytes.set(data,20)
  words.setUint32(20+size,bin.length,true)
  words.setUint32(24+size,0x004e4942,true)
  bytes.set(bin,28+size)
  return bytes
}
async function archive(edit=()=>{}){
  const glb=box(),hash=await sha(glb)
  const doc={title:'试放',fps:24,duration:36,stage:{},actors:[],dialogue:[],shots:[],
    props:[{id:'item',name:'盒子',asset:'glb:'+hash,position:xyz(.75,1.2,.2),rotation:xyz(0,20,0),scale:xyz(1,1,1)}]}
  edit(doc)
  const files={'project.director':bytesOf(doc),['Models/'+hash+'.glb']:glb,'Credits/a.txt':new Uint8Array([1,2,3])}
  let manifest=''
  for(const [name,file] of Object.entries(files))manifest+=await sha(file)+'  '+name+'\n'
  return zipSync({...files,'package.sha256':new TextEncoder().encode(manifest)})
}

test('a new unbound GLB survives preview, approval, native export, replay and byte-exact undo',async()=>{
  const input=await archive()
  const {source}=await fromPackage(input,'take.directorpack',[])
  const session=createSession(source)
  const edit=choose(source,{...choices(source)[0],value:4})
  const pending=session.propose(edit)
  const render=take=>bake(createTake(take),undefined,take)
  const cache=render(pending.project)
  const frames=track(pending.project,cache)
  assert.equal(frames.length,32)
  assert.equal(frames[0].tick,4)
  assert.ok(frames[0].position[1]<1.2)
  assert.ok(Math.abs(frames.at(-1).position[1]-.15)<.01)
  assert.ok(cache.frames.some(f=>f.flags[14]))
  assert.deepEqual(session.project,source)
  const output=await savePackage(session.approve(pending.id),cache)
  const orig=await readPack(input),next=await readPack(output)
  assert.deepEqual(next.parts['Credits/a.txt'],orig.parts['Credits/a.txt'])
  const keys=next.doc.props[0].motion
  assert.equal(keys[0].curve,'Hold')
  assert.equal(keys[0].frame,3)
  assert.equal(keys[1].position.x,-frames[0].position[0])
  assert.equal(keys.at(-1).frame,35)
  const {source:reopened}=await fromPackage(output,'copy.directorpack',[])
  assert.deepEqual(choices(reopened),[])
  const replay=render(reopened)
  for(const row of frames)assert.deepEqual(replay.frames[row.tick].meshPoses[0].position,row.position)
  const undo=session.undo()
  session.approve(undo.id)
  assert.deepEqual(await savePackage(session.project,render(session.project)),input)
  assert.deepEqual(input,orig.bytes)
})

test('新建单道具作品，重算外形、反向定位、归档和撤销不依赖本机采样库',async()=>{
  await R.init()
  for(const sign of [1,-1]){
    const input=await archive(d=>{
      d.fps=30
      d.props[0].id='道具-'+sign
      d.props[0].scale=xyz(.8,1.2,.6)
      d.props[0].rotation=xyz(13,37*sign,-8*sign)
      d.props[0].position.x*=sign
    })
    const {source}=await fromPackage(input,'blank.directorpack',[])
    const base=choose(source,{...choices(source)[0],value:7})
    const session=createSession(base)
    const cache0=await renderStage(base,R)
    const raw=await savePackage(base,cache0)
    const next=choose(base,{action:'landing',id:base.native.id})
    assert(!base.native.active.landing)
    const plan=session.propose(next)
    assert.deepEqual(session.project,base)
    const cache=await renderStage(plan.project,R)
    assert(cache.landing.first.tick>7)
    assert.deepEqual(cache.frames.slice(0,7),cache0.frames.slice(0,7))
    await assert.rejects(savePackage(base,cache),/落地预览/)
    await assert.rejects(savePackage(next,cache0),/落地预览/)
    const approved=session.approve(plan.id)
    const output=await savePackage(approved,cache)
    const opened=await fromPackage(output,'altered.directorpack',[source])
    assert.throws(()=>opened.validate(cache0),/重新采样/)
    const recovered=opened.alternate()
    const replay=await renderStage(recovered.source,R)
    recovered.validate(replay)
    assert.deepEqual(replay.frames,cache.frames)
    const undo=session.approve(session.undo().id)
    assert.deepEqual(await savePackage(undo,await renderStage(undo,R)),raw)
    const bad=structuredClone(next)
    bad.systems.rigid.hz=240
    await assert.rejects(renderStage(bad,R),/松手时刻/)
    const copy=await fromPackage(output,'altered.directorpack',[])
    const readOnly=await renderStage(copy.source,R)
    for(const f of cache.frames.slice(7).reverse())
      assert.deepEqual(readOnly.frames[f.tick].meshPoses[0].position,f.meshPoses[0].position)
  }
})

test('a stale or damaged package cannot become a new take',async()=>{
  const input=await archive(),bad=unzipSync(input)
  bad['Credits/a.txt'][0]++
  await assert.rejects(readPack(zipSync(bad)),/清单/)
  await assert.rejects(readPack(zipSync({...bad,'Credits/../extra.txt':new Uint8Array()})),/路径/)
  await assert.rejects(exportCopy(input,{signature:'stale'},[]),/已变更/)
  const other=await archive(d=>d.actors.push({id:'performer'}))
  await assert.rejects(fromPackage(other,'cast.directorpack',[]),/采样/)
})

test('native handoff has an exclusive carry end and wear holds the last frame inclusively',async()=>{
  const {doc}=await readPack(await archive())
  const frames=[pose(34),pose(35)]
  const plan={kind:'wear',link:'a',start:34,id:'item'}
  doc.props[0].wear=[{start:0,end:35,id:'a'}]
  assert.equal(patchDocument(doc,plan,frames).props[0].wear[0].end,33)
  assert.equal(doc.props[0].wear[0].end,35)
  assert.throws(()=>patchDocument(doc,plan,frames.slice(1)),/完整/)
  doc.props[0].wear=[]
  doc.handoffs=[{prop:'item',id:'a',frame:21,giver:'u',receiver:'v',carryEnd:-1,giverHand:'Left'}]
  doc.actors=[{id:'u'},{id:'v',position:xyz(0,0,0)}]
  const trial={...plan,kind:'handoff',offset:[.1,0,.2]}
  const result=patchDocument(doc,trial,frames)
  assert.equal(result.handoffs[0].carryEnd,34)
  assert.equal(result.handoffs[0].release,12)
  assert.deepEqual(result.actors[1].position,xyz(-.1,0,.2))
  assert.deepEqual(doc.actors[1].position,xyz(0,0,0))
  assert.throws(()=>patchDocument(result,trial,frames),/其他运动/)
  assert.throws(()=>patchDocument(doc,{...trial,pose:{id:'wrong'}},frames),/缓出/)
})

test('native YXZ export stays continuous through either gimbal lock and a full turn',()=>{
  for(const sign of [-1,1]){
    let previous=[sign*89,179,7]
    for(let i=0;i<=360;i++){
      const angles=[sign*(89+i/10),179+i,7]
      const q=new Quaternion().setFromEuler(new Euler(...angles.map(a=>a*Math.PI/180),'YXZ'))
      const now=asEuler([q.x,-q.y,-q.z,q.w],previous)
      assert.ok(now.every((a,j)=>Math.abs(a-previous[j])<1.01))
      previous=now
    }
  }
})
