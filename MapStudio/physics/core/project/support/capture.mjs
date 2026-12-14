// 本地证据适配器。SDK 不依赖 Node、样例目录或演员名称。
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'

export const sha = bytes=>createHash('sha256').update(bytes).digest('hex')
const xyz = ({x,y,z})=>[-x,y,z]
const quat = ({x,y,z,w})=>[x,-y,-z,w]
const read = name=>JSON.parse(readFileSync(name,'utf8'))
export function readCapture(dir,id,expected) {
  const tag=String(id)
  const info=read(join(dir,'verified.json')).find(x=>x.label===tag)
  assert.equal(info.copy,expected)
  assert.equal(sha(readFileSync(join(dir,tag+'.directorpack'))),expected)
  const load=key=>{
    const bytes=readFileSync(join(dir,tag+'.'+key+'.json'))
    assert.equal(sha(bytes),info[key])
    return JSON.parse(bytes)
  }
  const clip=load('actors'), world=load('world')
  load('states')
  assert.equal(clip.copy,expected)
  assert.equal(world.fps,clip.fps)
  assert.equal(clip.duration,info.reverse)
  assert.equal(world.checkedReverse,clip.duration)
  assert.equal(world.frames.length,clip.frames.length)
  const rotations=[]
  for(const [tick,row] of world.frames.entries()) {
    assert.equal(tick,row.tick)
    const sdk=clip.frames[tick]
    assert.equal(tick,sdk.tick)
    rotations[tick]={}
    for(const actor of row.actors) {
      const dest=sdk.actors.find(x=>x.id===actor.id)
      assert.equal(actor.joints.length,info.rig[actor.id])
      const rot=rotations[tick][actor.id]={}
      for (const bone of actor.joints) {
        const pos=xyz(bone.position), measured=dest.joints[bone.name]
        assert.ok(pos.every((x,j)=>x===measured[j]),bone.name)
        rot[bone.name]=quat(bone.rotation)
      }
    }
  }
  const {copy,actors,world:worldHash,states}=info
  return {clip,rotations,binding:{copy,actors,world:worldHash,states}}
}

export function fixture(root,id) {
  assert.ok([0,1].includes(id))
  const meta=read(join(root,'retreat/copy-1jturM/report.json'))[id]
  const audit=read(join(root,'retreat/audit-8xd6thc9',id+'.json'))
  assert.ok(audit.clear && audit.giverAndPropExact && audit.rewind)
  assert.deepEqual([audit.source,audit.copy,audit.ordinary],[meta.source,meta.copy,meta.guide])
  const reference=readCapture(join(root,'anglecapture/run-mocat580'),id,meta.source)
  const edited=readCapture(join(root,'retreat/world-1opy8km6'),id,meta.copy)

  const native=join(root,'combined/check-16')
  const data=readFileSync(join(native,id+'.take.json'))
  const ordinary=JSON.parse(data)
  const raw=readFileSync(join(root,'combined/before-t3g6pvkq',id+'.states.json'))
  const states=JSON.parse(raw).states
  assert.equal(sha(readFileSync(join(native,id+'.directorpack'))),meta.guide)
  // archive 内嵌的是编辑前的源工程。当前副本由落地审计与外附手臂轨分别绑定。
  assert.equal(sha(Buffer.from(ordinary.native.archive,'base64')),ordinary.native.signature)
  assert.equal(ordinary.native.combined.clip.copy,meta.guide)
  assert.equal(ordinary.native.review.copy,meta.guide)
  assert.equal(ordinary.fps,reference.clip.fps)
  assert.equal(ordinary.frames.length,reference.clip.duration)
  const actor=meta.edit.actor, side=meta.edit.side.toLowerCase()
  const interval=[meta.frame,ordinary.native.active.start-1]
  const input={reference:reference.clip,edited:edited.clip,actor,interval}
  for (const [t,f] of ordinary.frames.entries()) {
    const sdk=f.actors.find(a=>a.id===actor)
    assert.equal(states[t].row.tick,t)
    for(const h of Object.values(states[t].row.hands).filter(h=>h.actor===actor)) {
      const hand=sdk.hands[h.hand.toLowerCase()]
      for(const key of ['palm','wrist']) assert.ok(xyz(h[key]).every((v,i)=>v===hand[key][i]))
    }
    assert.equal(audit.rows[t].tick,t)
  }
  return {input,ordinary,side,audit,reference,edited,binding:{actor,interval,
    ordinary:{copy:meta.guide,take:sha(data),states:sha(raw)},reference:reference.binding,edited:edited.binding}}
}
