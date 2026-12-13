import {readFile,writeFile,mkdtemp} from 'node:fs/promises'
import {homedir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {sha} from './pack.mjs'
import {choose,choices} from './model.mjs'
import {adjustWalk} from '../grade/edit.mjs'
const base=join(homedir(),'Documents/ZaojingReview/CinePhysics-1213/core')
const root=join(base,'project')
const [copies=join(root,'copy-bJRbtJ'),rigs=join(root,'player/joints-2d5j2bk0'),
  live=join(base,'grade/live/run-mSQ33f'),readback=join(root,'player/read-692g7e_v')]=process.argv.slice(2)
const dir=await mkdtemp(join(root,'studio-'))
console.log(dir)
const load=async path=>JSON.parse(await readFile(path,'utf8'))
const measures=await load(process.argv[6]??join(root,'player/surface-926t7nsc/geometry.json'))
const save=(file,data)=>writeFile(join(dir,file),JSON.stringify(data),{flag:'wx'})
function appendBones(tracks,frames){
  assert.equal(tracks.frames.length,frames.length)
  for(const [tick,f] of frames.entries()){
    const pose=tracks.frames[tick]
    assert.equal(pose.tick,tick)
    for(const a of f.actors){
      const joints=pose.actors.find(p=>p.id===a.id).joints
      a.joints=joints
      for(const [key,h] of Object.entries(a.hands)){
        const side=key[0].toUpperCase()+key.slice(1)
        const wrist=joints[side+'Hand']
        assert(Math.hypot(...wrist.map((n,i)=>n-h.wrist[i]))<1e-5,'关节与手腕采样不一致 '+a.id+' '+tick)
        h.fingers={}
        for(const digit of ['Thumb','Index','Middle','Ring','Little']){
          const chain=[1,2,3].map(v=>joints[side+digit+v]).filter(Boolean)
          if(chain.length)h.fingers[digit.toLowerCase()]=chain
        }
      }
    }
  }
}
for(let i=0;i<3;i++){
  const take=await load(join(copies,i+'.original.take.json'))
  const original=await load(join(rigs,i+'.original.json'))
  const updated=await load(join(rigs,i+'.approved.json'))
  assert.equal(original.packageSHA256,take.native.signature)
  assert.equal(updated.packageSHA256,await sha(await readFile(join(copies,i+'.directorpack'))))
  assert.equal(original.fps,take.fps)
  assert.equal(updated.fps,take.fps)
  appendBones(original,take.frames)
  const n=take.native
  if(n.kind==='wear'){
    const revised=await load(join(readback,'edited-read.json'))
    const revisedFrames=structuredClone(take.frames)
    for(const [t,frame] of revisedFrames.entries()){
      for(const h of revised.forward[t].hands){
        const a=frame.actors.find(a=>a.id===h.actor)
        const point=p=>[-p.x,p.y,p.z],q=h.rotation
        a.hands[h.hand.toLowerCase()]={wrist:point(h.wrist),palm:point(h.palm),rotation:[q.x,-q.y,-q.z,q.w]}
      }
    }
    appendBones(updated,revisedFrames)
    n.releaseSample={start:revised.release,actors:revisedFrames.map(f=>f.actors)}
    n.heldActors=take.frames.map(f=>f.actors)
  }else{
    const approved=n.samples.find(c=>c.start===c.pose?.start)
    appendBones(updated,approved.frames)
    for(const [series,code] of [[take.frames,'author'],[approved.frames,'soft']]){
      const rows=measures[i+'-'+code]
      assert.equal(rows.length,series.length)
      for(const [tick,f] of series.entries()){
        const row=rows[tick]
        assert.equal(row.tick,tick)
        f.channels={surfaces:{pairs:row.allPairs}}
      }
    }
  }
  take.metadata.description='导演作品 · 全身和双手按实采骨点显示。地面 Y = 0 米，质量 1 千克。确认后可另存导演作品。'
  const active=choose(take,choices(take)[0])
  assert(active.frames.every(f=>f.actors.every(a=>a.joints?.Head&&a.joints.Pelvis)))
  await save(i+'.original.take.json',take)
}
const stage=await load(join(live,'dock.original.take.json'))
const flat=await load(join(base,'ensemble02/dock.original.take.json'))
const expected=await load(join(live,'dock.moved.take.json'))
stage.metadata.levelWalk={format:flat.format,fps:flat.fps,metadata:{sceneBase:flat.metadata.sceneBase},
  systems:{actors:flat.systems.actors},frames:flat.frames.map(f=>({actors:f.actors}))}
stage.metadata.description='按原地形贴坡。沿 Z 移动 75 厘米可绕开挡板和挂布。刚体用倾斜盒近似，水域采用统一深度。'
const moved=adjustWalk(stage,{id:stage.metadata.grade.id,value:[0,0,.75]})
let error=0
for(const [i,f] of moved.frames.entries()){
  const j=expected.frames[i].actors[0].joints
  for(const [k,v] of Object.entries(f.actors[0].joints))error=Math.max(error,Math.hypot(...v.map((x,a)=>x-j[k][a])))
}
assert(error<1e-6,'换位与独立坡面复算不符 '+error)
await save('dock.original.take.json',stage)
await save('dock.moved.take.json',moved)
console.log({dir,error})
