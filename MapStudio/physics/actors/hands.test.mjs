import test from 'node:test'
import assert from 'node:assert/strict'
import {adaptHands} from './hands.mjs'
import {createSystem as grasp} from '../grasp/index.mjs'
import {axisAngle,rotate,compose,inv,dist} from './math.mjs'

const I=[0,0,0,1],twist=axisAngle([1,0,0],.5)
const near=(p,q)=>assert.ok(dist(p,q)<1e-8,JSON.stringify({p,q}))
const actor={
  id:'lead',joints:{LeftForearm:[0,1,0],LeftHand:[1,1,0],LeftPalm:[1.1,1,0],LeftIndexTip:[1.2,1,0]},
  rotations:{LeftForearm:I,LeftHand:twist,LeftIndexTip:twist,Chest:I},
  hands:{left:{
    elbow:[0,1,0],wrist:[1,1,0],palm:[1.1,1,0],normal:[1,0,0],rotation:twist,forearmRotation:I,
    pads:{contact:[1.12,1,0]},fingers:{index:[[1.14,1,0],[1.2,1,0]]},
    glove:{palm:.002},radii:{index:.008},intent:'grab',closure:.9,targetBody:'prop'
  },right:{tracked:false}}
}
function corrected(){
  const joints={...actor.joints,LeftHand:[0,2,0],LeftPalm:[0,0,0]}
  return {...actor,...adaptHands(actor,joints),joints}
}

test('world hand samples follow forearm swing once, retaining twist, intent and local dimensions',()=>{
  const before=structuredClone(actor),out=corrected(),h=out.hands.left
  near(h.wrist,out.joints.LeftHand)
  near(h.elbow,out.joints.LeftForearm)
  near(h.palm,[0,2.1,0])
  near(out.joints.LeftPalm,h.palm)
  near(h.pads.contact,[0,2.12,0])
  near(h.fingers.index[1],[0,2.2,0])
  near(h.fingers.index[1],out.joints.LeftIndexTip)
  near(h.normal,[0,1,0])
  near(rotate(h.rotation,[1,0,0]),h.normal)
  near(compose(inv(h.forearmRotation),h.rotation),twist)
  near(out.rotations.LeftHand,h.rotation)
  near(out.rotations.LeftIndexTip,h.rotation)
  assert.deepEqual(out.rotations.Chest,I)
  for(const key of ['targetBody','intent','closure','glove','radii'])assert.deepEqual(h[key],actor.hands.left[key])
  assert.deepEqual(out.hands.right,actor.hands.right)
  assert.deepEqual(actor,before)
})

test('measured pad drives actual grasp at the corrected location only',()=>{
  const hasGrip=sample=>{
    const system=grasp(),body={id:'prop',position:[0,2.12,0],rotation:I,grips:[{id:'contact',position:[0,0,0]}]}
    let result
    for(let tick=0;tick<5;tick++)result=system.step({
      actors:[sample],bodies:[body],events:[],channels:{},dt:1/30,time:tick/30,tick
    })
    return result.channels.grasp.owners[0]?.actorId
  }
  assert.equal(hasGrip(actor),undefined)
  assert.equal(hasGrip(corrected()),'lead')
})

test('right side aliases, missing tracking, zero length and near half-turn stay finite',()=>{
  const j={RightWrist:[1,0,0],RightElbow:[0,0,0],RightPalm:[1,.1,0]}
  const raw={joints:j,rotations:{RightHand:I}}
  const solved={...j,RightWrist:[-1,1e-10,0]}
  const a=adaptHands(raw,solved),b=adaptHands(raw,{...j,RightWrist:[-1,0,1e-10]})
  near(a.rotations.RightHand,b.rotations.RightHand)
  near(rotate(a.rotations.RightHand,[1,0,0]),[-1,0,0])
  near(solved.RightPalm,[-1,-.1,0])
  const zero={...j,RightWrist:[0,0,0]}
  adaptHands(raw,zero)
  near(zero.RightPalm,[0,.1,0])
  assert.deepEqual(adaptHands({joints:{},hands:{left:{tracked:false}}},{}),{})
})
