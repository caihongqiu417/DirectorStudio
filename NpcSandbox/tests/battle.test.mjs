import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import * as T from 'three'
import {bindReports,choreograph,directTake} from '../sdk/director.mjs'
import {blockingAt} from '../sdk/blocking.mjs'
import {ensemble} from '../app/ensemble.mjs'

const members=[
  {id:'snow',team:'dawn',look:'azurite'},
  {id:'ember',team:'void',look:'cinnabar'},
  {id:'sea',team:'dawn',look:'harborWoman'},
  {id:'wind',team:'void',look:'harborMan'}
]
function scene(fps=30){
  const cues=[
    ['wind','snow','miss'],
    ['sea','ember','block'],
    ['snow','wind','hit'],
    ['ember','sea','hit']
  ].map(([actor,target,result],i)=>({
    actor,target,action:'skill',text:'',pcm:'',skill:'pulse',frame:i*2*fps,frames:2*fps,
    director:{kind:'cast',release:.9,arrival:1.3,side:i%2?1:-1,leap:i===2,result,down:i===2}
  }))
  return directTake({genre:'fantasy',fps,cast:members,cues,frames:8*fps})
}
const wrap=x=>Math.atan2(Math.sin(x),Math.cos(x))
const distance=(p,q)=>Math.hypot(p.x-q.x,p.z-q.z)

test('按队形重排，出手对准实际对手，换帧率、站距和倒拖不改变事件',()=>{
  for(const fps of [24,30,60])for(const spread of [.84,1.16]){
    const take=scene(fps)
    take.cast=[members[2],members[0],members[3],members[1]]
    const reopen=JSON.parse(JSON.stringify(take))
    const active=new Set()
    let previous
    for(let f=0;f<take.frames;f++){
      const {poses,a,b,t,info}=choreograph(take,f,spread)
      for(const [i,p] of poses.entries()){
        assert.ok(p.kinetics)
        assert.equal(Math.sign(p.x),take.cast[i].team==='dawn'?-1:1)
        assert.ok(Math.hypot(p.x,p.z)<=4.071)
        assert.ok(poses.every(q=>p===q||distance(p,q)>1.45))
        if(previous){
          assert.ok(Math.abs(wrap(p.yaw-previous[i].yaw))*fps<7)
          if(distance(p,previous[i])>.003&&i!==a&&i!==b)active.add(i)
        }
        if((i===a||i===b)&&t>.43)assert.equal(p.partner,i===a?b:a)
      }
      if(Math.abs(t-info.release)<.51/fps){
        const caster=poses[a],other=poses[b]
        assert.ok(Math.abs(wrap(caster.yaw-Math.atan2(other.x-caster.x,other.z-caster.z)))<1e-6)
        assert.equal(caster.air>.6,info.leap)
      }
      previous=poses
    }
    assert.equal(active.size,4)
    for(const f of [take.frames-1,0,5*fps,2*fps,5*fps-1]){
      assert.deepEqual(choreograph(reopen,f,spread).poses,blockingAt(take,f,spread))
    }
  }
})

test('宿主改判后取消击退与跪地，接触之前不预演受击',()=>{
  const source=scene()
  const report={index:2,actor:'snow',target:'wind',skill:'pulse',releaseFrame:147}
  function target(result,f){
    const take=bindReports(source,[{...report,result,contactFrame:['hit','block'].includes(result)?159:null}])
    const {poses}=choreograph(take,f)
    return poses[3]
  }
  for(let f=120;f<159;f++){
    const expected=target('unknown',f),p=target('hit',f)
    assert.equal(p.kinetics.kind,'ready')
    assert.deepEqual([p.x,p.z,p.yaw,p.air,p.down],[expected.x,expected.z,expected.yaw,0,0])
    assert.equal(p.step.load,0)
  }
  assert.equal(target('hit',159).kinetics.kind,'impact')
  assert.equal(target('hit',159).kinetics.t,0)
  assert.ok(target('hit',166).air>.18)
  assert.equal(target('hit',176).step.airborne,false)
  assert.ok(target('hit',176).step.landingAge>0)
  const fallen=target('hit',190)
  assert.equal(fallen.down,1)
  assert.equal(distance(fallen,target('hit',237)),0)
  assert.equal(target('block',157).kinetics.kind,'brace')
  assert.equal(target('miss',157).kinetics.kind,'evade')
  assert.ok(distance(target('miss',160),target('miss',140))>.54)
  for(const result of ['miss','block','unknown'])for(const f of [159,167,178,190,237]){
    assert.equal(target(result,f).down,0)
    assert.notEqual(target(result,f).kinetics.kind,'impact')
  }
})

// Decode the packaged rigs and skin them on the CPU. Only transport and
// texture decoding are substituted, as the geometry needs neither a GPU nor a server.
async function load(t){
  const old={self:globalThis.self,ProgressEvent:globalThis.ProgressEvent,createImageBitmap:globalThis.createImageBitmap}
  t.after(()=>Object.assign(globalThis,old))
  globalThis.self=globalThis
  globalThis.ProgressEvent??=class {}
  globalThis.createImageBitmap=async()=>({width:1,height:1,close(){}})
  const read=path=>readFileSync(new URL('..'+path,import.meta.url))
  const native=globalThis.fetch,urls=[]
  t.mock.method(globalThis,'fetch',async path=>path==='/app/humans/conversation.json'?new Response(read(path)):native(path))
  t.mock.method(T.DefaultLoadingManager,'resolveURL',path=>{
    if(path.startsWith('blob:'))return path
    assert.match(path,/^\/app\/(hero|humans)\/\w+\.glb$/)
    const url=URL.createObjectURL(new Blob([read(path)]))
    urls.push(url)
    return url
  })
  try{return await ensemble(new T.Scene(),null,true)}
  finally{for(const url of urls)URL.revokeObjectURL(url)}
}

const point=o=>o.getWorldPosition(new T.Vector3())
const rotation=o=>o.getWorldQuaternion(new T.Quaternion())
function handGap(mesh){
  const {skinWeight,skinIndex}=mesh.geometry.attributes
  const hands=[[],[]]
  for(const i of new Set(mesh.geometry.index.array)){
    let joint=0
    for(let k=1;k<4;k++)if(skinWeight.getComponent(i,k)>skinWeight.getComponent(i,joint))joint=k
    const name=mesh.skeleton.bones[skinIndex.getComponent(i,joint)].name
    if(/^(wrist|finger)/.test(name))hands[name.endsWith('L')?0:1].push(i)
  }
  assert.ok(hands.every(h=>h.length))
  const v=new T.Vector3()
  return bones=>{
    const axis=point(bones['finger3-1L']).sub(point(bones['finger3-1R'])).normalize()
    // A positive gap along one axis rules out intersections. A negative
    // projection would require checking the triangles individually.
    return hands.reduce((sum,indices,j)=>{
      let low=Infinity
      for(const i of indices){
        mesh.getVertexPosition(i,v).applyMatrix4(mesh.matrixWorld)
        low=Math.min(low,(j?-1:1)*v.dot(axis))
      }
      return sum+low
    },0)
  }
}

function soles(mesh){
  const {position}=mesh.geometry.attributes
  const parts=[[],[],[]]
  for(const i of new Set(mesh.geometry.index.array)){
    const right=position.getX(i)<0
    if(position.getY(i)<.19)parts[right?1:0].push(i)
    else if(right&&position.getY(i)<.62)parts[2].push(i)
  }
  const v=new T.Vector3()
  return j=>{
    let y=Infinity
    for(const i of parts[j])y=Math.min(y,mesh.getVertexPosition(i,v).applyMatrix4(mesh.matrixWorld).y)
    return y
  }
}

test('四套蒙皮逐帧量承重、腾空、前臂和跪地，跳帧后同一落点',async t=>{
  const take=scene(),place=await load(t)
  function at(f){
    const {cue,t,duration,poses}=choreograph(take,f)
    const people=place(take,f,1,cue,t,duration)
    return people.map(({person},i)=>({person,p:poses[i]}))
  }
  const first=at(239)
  const gaps=first.map(({person})=>handGap(person.body.getObjectByName('FaceBody')))
  const feet=first.map(({person})=>{
    const garment=person.body.getObjectByName('FantasyCostume')
    return soles(garment.getObjectByName('Azurite')||garment.getObjectByName('Cinnabar'))
  })
  const mark=point(first[3].person.bones.root)
  let air=0,landing=0
  const prev=new Map()
  for(let f=0;f<take.frames;f++){
    for(const [i,{person:{bones},p}] of at(f).entries()){
      if(p.kinetics.kind==='cast'||p.kinetics.kind==='brace')assert.ok(gaps[i](bones)>.002,'掌指间隙不足 '+f+i)
      for(const [j,s] of ['L','R'].entries()){
        const key=i+s,ankle=point(bones['foot'+s]),wrist=bones['wrist'+s],elbow=bones['lowerarm01'+s]
        const forearm=point(wrist).sub(point(elbow))
        const hand=point(bones['finger3-1'+s]).sub(point(wrist))
        const q=rotation(wrist),local=rotation(elbow).invert().multiply(q)
        const u=p.step.swing[j].phase
        const support=(u===0||u===1)&&p.air===0
        const old=prev.get(key)
        if(old){
          if(old.support&&support)assert.ok(ankle.distanceTo(old.ankle)<.0005,'支撑滑动 '+f+key)
          assert.ok(old.q.angleTo(q)<.86,'手背翻面 '+f+key)
          assert.ok(old.local.angleTo(local)<.12,'腕部相对前臂突转 '+f+key)
        }
        assert.ok(forearm.angleTo(hand)<.35,'折腕 '+f+key)
        if(support)assert.ok(Math.abs(feet[i](j))<.001,'鞋底悬空 '+f+key)
        if(i===0&&p.air>.6)assert.ok(feet[i](j)>.58)
        prev.set(key,{ankle,q,local,support})
      }
      if(i===0&&p.air>.6)air++
      if(i===0&&p.step.catchStep>.75)landing++
      if(i===3&&p.down===1){
        const knee=feet[i](2)
        assert.ok(knee>=-.001&&knee<.008,'膝盖高度 '+knee)
      }
    }
  }
  assert.ok(air>=6&&landing>=2)
  assert.deepEqual(point(at(239)[3].person.bones.root),mark)
  // The two-handed seal follows a lower path if recut as a grounded cast.
  take.cues[2].director.leap=false
  for(let f=120;f<180;f++)assert.ok(gaps[0](at(f)[0].person.bones)>.002,'地面结印 '+f)
})
