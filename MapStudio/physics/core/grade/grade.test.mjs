import test from 'node:test'
import assert from 'node:assert/strict'
import {dist} from '../../actors/math.mjs'
import {fitWalking} from './index.mjs'
import {createIndexedFloor} from './cells.mjs'
import {corridorSample,walkingPreview} from './preview.mjs'

const rig={heel:.05,toe:.025}
const j={Pelvis:[0,.9,0]}
function captured(side,x){
  j[side+'Thigh']=[x,.9,0]
  j[side+'Shin']=[x,.45,.125]
  j[side+'Foot']=[x,.05,0]
  j[side+'Toes']=[x,.025,.2]
}
captured('Left',-.1)
captured('Right',.1)
const contacts=['Left','Right'].map(side=>({kind:'foot',weight:1,side,touching:true}))
const frame={joints:j,contacts}
const sample=(x,z)=>p=>({valid:true,unit:'m',normal:[-x,1,-z],point:[p[0],x*p[0]+z*p[2],p[2]]})
const options={floor:0,fps:30,rig,sample:sample(.05,.1)}
const close=(a,b,tol=1e-6)=>assert(Math.abs(a-b)<tol,a+' vs '+b)

test('positive and negative grade preserve horizontal heel pins, sole length and both legs',()=>{
  const original=structuredClone(frame)
  for(const rate of [24,30,60])for(const sign of [-1,1]){
    const opts={...options,fps:rate,sample:sample(sign*.15,sign*.18)}
    for(const {joints:out} of fitWalking([frame,frame,frame],opts)){
      for(const side of ['Left','Right']){
        for(const [bone,radius] of [['Foot',rig.heel],['Toes',rig.toe]]){
          const p=out[side+bone]
          close(p[1]-radius,opts.sample(p).point[1])
        }
        for(const axis of [0,2])close(out[side+'Foot'][axis],j[side+'Foot'][axis])
        for(const [a,b] of [['Thigh','Shin'],['Shin','Foot'],['Foot','Toes']])
          close(dist(out[side+a],out[side+b]),dist(j[side+a],j[side+b]))
      }
    }
  }
  assert.deepEqual(frame,original)
})

test('a steep foot lifting off is free to rotate without adding a toe pin',()=>{
  const swing=structuredClone(frame)
  swing.contacts=[]
  swing.joints.LeftFoot=[-.1,.28,0]
  swing.joints.LeftToes=[-.1,.12,.015]
  const result=fitWalking([swing],{...options,sample:sample(.12,-.3)})[0].joints
  close(dist(result.LeftFoot,result.LeftToes),dist(swing.joints.LeftFoot,swing.joints.LeftToes))
  assert(result.LeftToes[1]>.08)
})

test('missing, excessive, or steep changes and a second support abort the proposal',()=>{
  for(const probe of [()=>({valid:false}),()=>({valid:true,unit:'m',normal:[0,.2,.9],point:[0,0,0]}),
    ()=>({valid:true,unit:'m',normal:[0,1,0],point:[0,1,0]})]){
    assert.throws(()=>fitWalking([frame],{...options,sample:probe}),/缓坡/)
  }
  assert.throws(()=>fitWalking([{joints:j,contacts:[{kind:'seat',weight:.5}]}],options),/座具/)
  assert.throws(()=>walkingPreview({metadata:{sceneBase:'a'}},'id',{revision:'b'}),/版本/)
})

const triangles=[{pi:0,face:6,points:[[0,0,0],[0,0,1],[1,0,0]]},
  {pi:0,face:9,points:[[1,0,0],[0,0,1],[1,0,1]]}]
const corridor={triangles,revision:'r',id:'floor',geometry:'base'}
test('terrain subset preserves source faces and agrees at bin edges and diagonals',()=>{
  const floor=corridorSample(corridor)
  for(const p of [[.2,0,.3],[.5,0,.5],[0,0,0],[1,0,1],[.77,0,.8]]){
    const hit=floor(p)
    assert(hit.valid)
    assert.equal(hit.sourceFace.face,p[0]+p[2]>1?9:6)
    close(hit.point[1],0)
  }
  assert.equal(floor([10,0,0]).reason,'no-floor')
  assert.throws(()=>corridorSample({...corridor,triangles:[]}),/地形来源/)
})
test('indexed probing keeps instance identities separate under mirrored scaling',()=>{
  const geo='mesh',mesh={hash:geo,min:[0,0,0],max:[1,0,1],primitives:[
    {positions:triangles[0].points.flat(),indices:[0,1,2]}]}
  const surface={role:'floor',id:'p',primitive:0}
  const bodies=['a','b'].map((id,i)=>({id,geometry:geo,position:[i*3,0,0],scale:[i?-1:2,1,1],rotation:[0,0,0,1],
    collision:'floor',surfaces:[surface]}))
  const scene={coordinates:'RH_Y_UP_METRES_XYZW',revision:'r',bodies,meshes:{[geo]:mesh}}
  const options={frame:{bodies,channels:{scene:{revision:'r'}}}}
  const floor=createIndexedFloor(scene,options)
  assert.equal(floor([.1,0,.1]).body,'a')
  assert.equal(floor([2.9,0,.1]).body,'b')
  assert.throws(()=>createIndexedFloor(scene,{...options,cellSize:0}),/正的网格/)
})
