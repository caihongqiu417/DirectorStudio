// Run from the extracted SDK. Simulate the audio clock without a device,
// a rendering engine or any model service.
import assert from 'node:assert/strict'
import {existsSync, readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {Stage, choreograph, validate} from '../sdk/index.mjs'

async function check(path){
  const take=validate(JSON.parse(readFileSync(path,'utf8')))
  assert.equal(take.genre,'fantasy')
  const actors=new Map(take.cast.map(p=>[p.id,p]))
  const skills=new Set(take.skills)
  assert.equal(new Set(take.cast.map(p=>p.team)).size,2)
  for(const actor of actors.values())if(actor.wardBy){
    assert.notEqual(actor.wardBy,actor.id)
    assert.equal(actors.get(actor.wardBy)?.team,actor.team)
  }
  const shots=[]
  let finished=false
  const stage=new Stage({
    start(){},
    cue(c,lateFrames){
      assert.equal(lateFrames,0)
      assert.equal(c,take.cues[shots.length])
      const actor=actors.get(c.actor),target=actors.get(c.target)
      if(c.action==='skill'){
        assert.ok(skills.has(c.skill))
        assert.notEqual(actor.team,target.team)
      }
      const pcm=Buffer.from(c.pcm,'base64')
      assert.equal(pcm.toString('base64'),c.pcm)
      assert.ok(pcm.length<=c.frames*1600)
      shots.push({frame:c.frame,actor:c.actor,target:c.target,action:c.skill||c.action,
        rehearsal:c.director?.result??'unknown',samples:pcm.length/2})
    },
    stop(){assert.fail('排演意外中断')},
    finish(){finished=true}
  })
  await stage.replace(async()=>take)
  for(let frame=0;frame<take.frames;frame++){
    stage.tick(frame/take.fps)
    const {poses}=choreograph(take,frame)
    assert.equal(poses.length,actors.size)
    for(const p of poses)assert.ok([p.x,p.z,p.yaw,p.air].every(Number.isFinite),'站位无效 '+frame)
  }
  stage.tick(take.frames/take.fps)
  assert.ok(finished)
  assert.equal(shots.length,take.cues.length)
  console.log(path,take.frames,'帧',take.fps,'fps')
  console.table(shots)
}

const paths=process.argv.slice(2)
if(!paths.length){
  paths.push('examples/eclipse.take.json')
  const other='examples/eclipse-ai.take.json'
  if(existsSync(other))paths.push(other)
}
for(const path of paths)await check(resolve(path))
