import test from 'node:test'
import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {armSample,target} from '../exchange/solver.mjs'
import {bytesOf} from '../pack.mjs'
import {bridge,stableRehearsal} from './transport.mjs'

const home=process.env.FADE_HOME
const pose=(a,b,c)=>({upper:{p:a,q:[0,0,0,1]},lower:{p:b,q:[0,0,0,1]},hand:{p:c,q:[0,0,0,1]}})
const reference=pose([0,0,0],[1,1,0],[2,0,0])
const gap=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]))
const equal=(a,b)=>{
  for(const k of ['upper','lower','hand']){
    assert(gap(a[k].p,b[k].p)<1e-9)
    assert(Math.min(gap(a[k].q,b[k].q),gap(a[k].q,b[k].q.map(x=>-x)))<1e-9)
  }
}
function reflect(v){
  return target(v).map((x,i)=>x+[4,-2,1][i])
}
function mirror(arm){
  return Object.fromEntries(Object.entries(arm).map(([part,{p,q:[x,y,z,w]}])=>[part,{p:reflect(p),q:[x,-y,-z,w]}]))
}
test('不可达、直臂和相反肘面均拒绝',()=>{
  const solve=(end,p)=>bridge(reference,end,reference,p,.5)
  assert.throws(()=>solve(reference,[4,1,0]),/臂展/)
  assert.throws(()=>solve(pose([0,0,0],[1,0,0],[2,0,0]),[2,0,0]),/退化/)
  assert.throws(()=>solve(pose([0,0,0],[1,-1,0],[2,0,0]),[2,0,0]),/反向/)
})
test('不依赖四元数符号，原输入不变',()=>{
  const start=structuredClone(reference)
  const end=structuredClone(start)
  end.upper.q=end.upper.q.map(x=>-x)
  equal(bridge(start,end,start,[2,0,0],.3).next,reference)
  assert.deepEqual(start,reference)
})
for(const k of ['1','2'])test('原生实采 '+k+' 的全部活动键换位、反放、重开与拒绝混用',{skip:!home},async()=>{
  const host=join(home,'casttrial/host-u5cq_o3x'),area=join(home,'fadewrist/stable-gJLeJA')
  const read=ext=>readFile(join(host,k+'.'+ext))
  const source=await read('directorpack'),world=await read('world.json'),states=await read('states.json')
  const seal=JSON.parse(await readFile(join(host,'receipt.json')))[k]
  const data=await readFile(join(area,k+'.target.json'))
  const plan=JSON.parse(data)
  const build=target=>stableRehearsal(source,seal,{world,states,target})
  const {track,bytes}=await build(data)
  assert.deepEqual(Buffer.from(bytes),await readFile(join(area,k+'.directorpack')))
  const {frames}=JSON.parse(world)
  for(const role of ['receiver','giver']){
    const [lo,hi]=plan.windows[role]
    const sample=t=>armSample(frames[t].actors.find(a=>a.id===track.link[role]),track.link[role+'Hand'])
    const a=sample(lo),b=sample(hi)
    for(let t=lo+1;t<hi;t++){
      const base=sample(t)
      const goal=target(plan.frames[t][role+'Delta']).map((v,i)=>v+base.hand.p[i])
      const u=(t-lo)/(hi-lo)
      const expected=bridge(a,b,base,goal,u).next
      equal(expected,bridge(b,a,base,goal,1-u).next)
      equal(mirror(expected),bridge(mirror(a),mirror(b),mirror(base),reflect(goal),u).next)
      assert.deepEqual(expected.hand.q,base.hand.q)
    }
  }
  await assert.rejects(build(bytesOf({...plan,world:'0'.repeat(64)})),/实采/)
  const altered=structuredClone(plan)
  altered.frames[track.link.frame].giverDelta=[.01,0,0]
  await assert.rejects(build(bytesOf(altered)),/交接帧/)
  const broken=structuredClone(plan)
  broken.frames[plan.windows.giver[0]+1].giverDelta=[0,0,0]
  await assert.rejects(build(bytesOf(broken)),/连续/)
})
