import assert from 'node:assert/strict'
import {isDeepStrictEqual} from 'node:util'
const finite=(a,n=3)=>Array.isArray(a)&&a.length===n&&a.every(Number.isFinite)
const unit=q=>{
  assert(finite(q,4))
  const length=Math.hypot(...q)
  assert(Math.abs(length-1)<1e-4,'四元数长度异常')
  return q.map(v=>v/length)
}
const distance=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]))
export function delta(a,b){
  for(const x of [a,b])assert(finite(x.position)&&finite(x.scale))
  const p=unit(a.rotation),q=unit(b.rotation)
  // q and -q describe the same turn. Chord length is precise near zero.
  const chord=Math.min(distance(p,q),distance(p,q.map(x=>-x)))
  return {mm:1000*distance(a.position,b.position),degrees:720/Math.PI*Math.asin(Math.min(1,chord/2)),
    scale:Math.max(...a.scale.map((v,i)=>Math.abs(v-b.scale[i])))}
}
export function maxima(rows){
  const output={}
  for(const unit of ['mm','degrees','scale']){
    const worst=rows.reduce((a,b)=>a&&a[unit]>=b[unit]?a:b,null)
    if(worst)output[unit]={value:worst[unit],tick:worst.tick,id:worst.id}
  }
  return output
}
function paths(a,b,key=''){
  if(isDeepStrictEqual(a,b))return []
  if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return [key]
  if(Array.isArray(a)&&a.length!==b.length)return [key]
  return [...new Set([...Object.keys(a),...Object.keys(b)])].flatMap(k=>paths(a[k],b[k],key+'/'+k))
}
function xyz(v){return [v.x,v.y,v.z]}
function near(a,b){return distance(a,b)<1e-7}

// The expected edit is inferred from the external sample stream and the
// original document. Never derive expected frame poses from the modified copy.
export function checkDocument(before,after,frames,offset,poseKey){
  const {tick:start,id}=frames[0]
  assert(Number.isInteger(start)&&start>=0&&start<before.duration)
  assert.equal(frames.length,before.duration-start)
  frames.forEach((row,i)=>{
    assert.equal(row.tick,start+i);assert.equal(row.id,id)
    delta(row,row)
  })
  const expected=structuredClone(before)
  const index=expected.props.findIndex(p=>p.id===id)
  assert(index>=0)
  const prop=expected.props[index],next=after.props[index]
  assert.equal(next.id,id)
  assert(!(prop.motion??[]).length,'本核验要求原始目标道具没有已有运动键')
  assert(!prop.terrainFollow&&!prop.physics?.enabled,'存在地形跟随或物理回放，需要单独检查覆盖顺序')
  const transfers=(expected.handoffs??[]).filter(h=>h.prop===id)
  const wearing=(prop.wear??[]).filter(w=>w.start<start&&w.end>=start)
  assert(transfers.length+wearing.length<=1,'同时存在多个潜在控制段')
  let control='free',receiver,giver
  if(poseKey!==undefined)assert.equal(transfers.length,1,'缓出对照需要明确的交接段')
  if(transfers.length){
    control='handoff'
    const cue=transfers[0],updated=after.handoffs.find(h=>h.id===cue.id)
    assert(cue.frame<start&&cue.carryStart<start)
    cue.carryEnd=start
    cue.missOnPurpose=true
    if(updated.release!==cue.release)cue.release=start-cue.frame-1
    receiver=cue.receiver
    giver=cue.giver
    if(poseKey!==undefined){
      const actor=expected.actors.find(a=>a.id===giver)
      assert(poseKey?.id&&poseKey.start===start&&poseKey.joints?.length,'缓出键缺少关节或起始帧与松手不符')
      assert(!actor.poses?.some(k=>k.id===poseKey.id),'给方已有同名键')
      assert(Number.isInteger(poseKey.fadeOut)&&poseKey.fadeOut>0)
      for(const joint of poseKey.joints)assert(finite(xyz(joint.degrees)))
      actor.poses=[...actor.poses??[],structuredClone(poseKey)]
      assert.deepEqual(after.actors.find(a=>a.id===giver)?.poses,actor.poses,'新增缓出与独立姿势键文件不一致')
    }
    assert(finite(offset))
    const a=expected.actors.find(a=>a.id===receiver),b=after.actors.find(a=>a.id===receiver)
    const baseline=xyz(a.position)
    const wanted=baseline.map((x,i)=>x+(i===0?-1:1)*offset[i])
    assert(near(wanted,xyz(b.position)),'接收者位移与预期不符')
    a.position={...a.position,x:b.position.x,y:b.position.y,z:b.position.z}
  }else if(wearing.length){
    control='wear'
    wearing[0].end=start-1
  }
  const guard=start>0?1:0
  assert.equal(next.motion.length,frames.length+guard,'逐帧键或保护键数量不符')
  for(const [i,k] of next.motion.entries()){
    assert.deepEqual(Object.keys(k).sort(),['curve','frame','position','rotation','scale'])
    assert.equal(k.frame,start+i-guard)
    for(const field of ['position','rotation','scale']){
      assert.deepEqual(Object.keys(k[field]).sort(),['x','y','z'])
      assert(finite(xyz(k[field])))
      if(i<guard)assert.deepEqual(k[field],prop[field],'保护键与基础姿态不一致')
    }
    assert.equal(k.curve,i<guard?'Hold':'Linear')
  }
  prop.motion=next.motion
  const unexpected=paths(expected,after)
  assert.deepEqual(unexpected,[],'未经说明的工程变化 '+unexpected.slice(0,10).join(', '))
  return {id,start,control,giver,receiver,offset:receiver?offset:undefined,frameCount:frames.length,
    pose:poseKey&&{id:poseKey.id,start:poseKey.start,hold:poseKey.hold,fadeOut:poseKey.fadeOut,joints:poseKey.joints.map(j=>j.joint)},
    exactFloatAngles:next.motion.slice(guard).every(k=>xyz(k.rotation).every(x=>Math.fround(x)===x)),
    changedPaths:paths(before,after),unrelatedChanges:unexpected}
}
