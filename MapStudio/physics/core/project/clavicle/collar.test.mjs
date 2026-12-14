import {test} from 'node:test'
import assert from 'node:assert/strict'
import {swing,ease} from './index.mjs'
import {records} from './measure.mjs'
import {Vector3,Quaternion} from 'three'

const joint=(...p)=>({p,q:[0,0,0,1]})
const input={collar:joint(0,0,0),upper:joint(.1,0,0),lower:joint(.2,-.2,.1),hand:joint(.4,-.2,.2)}
const vector=(a,b)=>new Vector3(...b.p).sub(new Vector3(...a.p))
function invariant(before,after){
  assert.deepEqual(before.hand,after.hand)
  assert.deepEqual(before.collar.p,after.collar.p)
  for(const [p,c] of [['collar','upper'],['upper','lower'],['lower','hand']]){
    const axis=(pose)=>vector(pose[p],pose[c]).applyQuaternion(new Quaternion(...pose[p].q).normalize().invert())
    assert(axis(before).distanceTo(axis(after))<1e-8)
  }
}
test('转动锁骨并复算手臂，保持骨长、腕点与腕姿',()=>{
  const before=structuredClone(input)
  for(const angle of [-1,0,1])invariant(before,swing(input,angle))
  assert.deepEqual(input,before)
})
test('共线或越界时不强行伸长，禁用帧不动',()=>{
  assert.equal(swing({...input,hand:joint(.6,0,0)},1),null)
  assert.equal(swing({...input,lower:joint(.25,.2499,0),hand:joint(.4,.5,0)},-1),null)
  assert.throws(()=>swing(input,NaN))
  const series=[input,input,input]
  const options={fps:24,allowed:[false,false,false]}
  assert.deepEqual(ease(series,options).poses,series)
  assert.throws(()=>ease(series,{...options,steps:0}))
  assert.throws(()=>ease(series,{...options,allowed:[true]}))
})
const home=process.env.SWIVEL_HOME
test('两个真实作品分别镜像和倒序，不改变腕点或扩大计划范围',{skip:!home},async()=>{
  for(const {chain,options} of await records(home)){
    const settings={...options,limitDps:576,arcDeg:2,maxShiftMM:6,maxElbowMM:18}
    const shot=ease(chain,settings)
    const mirrored=structuredClone(chain)
    for(const row of mirrored)for(const {p,q} of Object.values(row)){
      p[0]*=-1;q[1]*=-1;q[2]*=-1
    }
    const forward=ease(mirrored,settings)
    const reverse=ease([...chain].reverse(),{...settings,allowed:[...settings.allowed].reverse()})
    assert.deepEqual(forward.changed,shot.changed)
    assert.deepEqual(reverse.changed.map(t=>chain.length-t-1).reverse(),shot.changed)
    for(const [t,pose] of shot.poses.entries()){
      invariant(chain[t],pose)
      assert.deepEqual(reverse.poses.at(-1-t),pose)
      assert.equal(forward.after.rows[t].degrees,shot.after.rows[t].degrees)
      if(!options.allowed[t])assert.deepEqual(chain[t],pose)
    }
    const {before,after}=shot
    assert(after.peaks.elbow.value<24.1&&after.peaks.elbow.value+5<before.peaks.elbow.value)
    assert(after.peaks.wrist.value<=before.peaks.wrist.value+.00001)
    assert(after.peaks.upperMM.value<=6&&after.peaks.lowerMM.value<=18)
  }
})
