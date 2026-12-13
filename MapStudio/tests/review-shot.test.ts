import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Box3,Vector3} from 'three'
import {blank,compile,Session,type NewNode} from '../sdk/index.js'
import {reviewShot,roadShot} from '../renderer/review-shot.js'

test('review frame follows the changed stretch for either drawing direction and both axes',()=>{
  for(const [x,z] of [[0,1],[1,0],[0,-1],[-1,0]]){
    const path:NewNode={id:'p',name:'小径',body:{kind:'path',points:[[-30*x,-30*z],[30*x,30*z]],width:4}}
    const hill:NewNode={id:'q',name:'高地',body:{kind:'patch',mode:'raise',amount:3,fade:3,
      area:[[-5,-5],[5,-5],[5,5],[-5,5]].map(([u,v])=>[x*14+u,z*14+v])}}
    const s=new Session({...blank(),terrain:{span:86,form:'plane'},nodes:[path,hill]})
    const p=s.world.nodes[0]
    if(p.body.kind!=='path')throw Error()
    const a=compile(s.world).ground
    const b=compile(s.propose([{op:'replace',node:{...p,body:{...p.body,gradeLimit:.1}}}]).world).ground
    const shot=roadShot(a,b,p.id,1.6)!
    assert.ok(shot)
    const [u,,v]=shot.target
    assert.ok(Math.hypot(u-14*x,v-14*z)<=6)
    const [i,h,j]=shot.eye
    assert.ok(h>Math.max(a.height([i,j]),b.height([i,j])))
    assert.deepEqual(roadShot(b,a,p.id,1.6),shot)
    const c=compile(s.propose([{op:'replace',node:{...p,position:[1,0,-1]}}]).world).ground
    assert.equal(roadShot(b,c,p.id,1.6),undefined)
    assert.equal(s.revision,0)
  }
})

test('added and removed geometry share a single review frame without changing their bounds',()=>{
  const site=compile(new Session(blank()).world)
  const origin=new Box3(new Vector3(-10,0,-2),new Vector3(-8,4,2))
  const other=origin.clone().translate(new Vector3(18,0,0))
  const a={site,boxes:new Map([['old',origin]])},b={site,boxes:new Map([['new',other]])}
  const shot=reviewShot(a,b,['old','new'],.6)!
  assert.deepEqual(shot.target,[0,2,0])
  assert.deepEqual(shot,reviewShot(b,a,['new','old'],.6))
  assert.equal(origin.max.x,-8)
  assert.equal(other.min.x,8)
  assert.equal(reviewShot(a,b,['absent'],1),undefined)
})

test('width-only preview frames both edges locally even when the ungraded road spans the whole tile',()=>{
  const s=new Session({...blank(),terrain:{span:600,form:'plane'},nodes:[
    {id:'r',name:'街道',body:{kind:'path',use:'road',points:[[-290,0],[290,0]],width:8}}
  ]})
  const path=s.world.nodes[0]
  if(path.body.kind!=='path')throw Error()
  const p=s.propose([{op:'replace',node:{...path,body:{...path.body,width:4}}}])
  const shot=roadShot(compile(s.world).ground,compile(p.world).ground,path.id,1.5)!
  assert.ok(shot.eye[1]>=8&&shot.eye[1]<20)
  assert.ok(Math.abs(shot.target[0])<1e-6)
})
