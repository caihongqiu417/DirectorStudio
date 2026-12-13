import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {map,npc,physics,skill,bridge,loadSkillRuntime,createProject,readProject,writeProject,previewProject} from '@director-studio/sdk'

const entries=JSON.parse(readFileSync('entries.json','utf8'))
for (const key of entries) {
  assert.ok(fileURLToPath(import.meta.resolve(key)).startsWith(join(process.cwd(),'node_modules')+join('/')),key)
  try { await import(key) }
  catch (cause) { console.error('Cannot import '+key,cause.message);process.exitCode=1 }
}
console.log(entries.length+' ES modules imported')
assert.ok(JSON.parse(readFileSync(new URL(import.meta.resolve('@director-studio/sdk/map/schema')),'utf8')).properties)
assert.ok(WebAssembly.validate(await skill.loadSkillWasm()))
const runtime=await loadSkillRuntime()
const project=skill.emptyProject()
const gesture=skill.createSkill('试演','demo')
project.skills.push(gesture)
const frame=runtime.sample(gesture,project.actors,0,project.actors[0].pos,project.aim)
assert.ok(frame)
const schedule=bridge.skillSchedule(project.skills,skill.actionDuration)
assert.deepEqual(schedule.skills,['demo'])
const sound=skill.music.designMusic('轻盈的三拍子，90 BPM')
assert.ok(skill.music.renderMusic(sound,[],.25,48000))
console.log('Skill WASM, score input, music and bridge OK')
const world=map.blank('试演',12,'stage')
const session=new map.Session(world)
const preview=session.propose([{op:'insert',node:{id:'yard',name:'院前石路',body:{
  kind:'path',points:[[-7,0],[7,0]],width:3,surface:'stone'
}}}], '石路')
const edited=session.approve(preview.id)
assert.equal(world.nodes.length,0)
assert.ok(map.compile(edited).objects.length)
assert.equal(typeof map.minisets.stage,'function')
assert.equal(typeof map.playability.planFrontages,'function')
writeFileSync('world.json',JSON.stringify(edited))
const layout=await physics.scene.loadScene('world.json',{fps:30})
assert.equal(layout.worldId,world.id)
console.log('Map preview, approval and direct scene load OK')
const take=await npc.compile({cast:[{id:'a',name:'甲'},{id:'b',name:'乙'}],...schedule},
  [{actor:'a',target:'b',action:'listen',text:''}],{synthesize:async lines=>lines.map(()=>Buffer.alloc(0))})
assert.ok(take.frames>0 && npc.blocking.blockingAt(take,0).length===2)
const source={format:'cine/take@1',fps:take.fps,frames:Array.from({length:12},()=>({})),
  systems:{rigid:{bodies:[{id:'ball',mode:'dynamic',position:[0,1,0],
    mass:1,shape:{type:'sphere',radius:.1}}]}}}
const timeline=physics.createTake(source)
try {
  const last=timeline.at(10)
  assert.ok(last.bodies[0].position[1]<timeline.at(0).bodies[0].position[1])
  assert.deepEqual(timeline.at(10),last)
} finally {timeline.dispose()}
assert.equal(physics.cloth.validate(physics.cloth.project()).shots.length,4)
console.log('NPC blocking, Rapier, rewind and 4-shot cloth validation OK')
const bytes=v=>new TextEncoder().encode(JSON.stringify(v))
const initial=createProject({modules:{map:bytes(edited),skill:bytes(project),npc:bytes(take),physics:bytes(source)}})
const after=previewProject(initial,{active:'skill'})
assert.equal(initial.active,'map')
assert.deepEqual(readProject(writeProject(after)),after)
console.log('Four project slots round-tripped')
const {createPlayRuntime}=await import('@director-studio/sdk')
const sim=await createPlayRuntime({skill:bytes(project),npc:bytes(take),timeline:bytes(source)})
try {
  assert.equal(sim.physics.mass,1)
  assert.equal(sim.cast[1].id,'b')
  let player={x:0,y:0,z:0},targets=[{id:'b',x:3,y:0,z:0}],hits=0
  for(let i=0;i<180;i++){
    const state=sim.step(1/60,{player,targets,direction:{x:1,z:0},cast:i===0?gesture.id:undefined})
    player=state.player
    targets=state.targets
    hits+=state.hits.length
  }
  assert.ok(hits>0&&targets[0].x>3)
  console.log('Node play runtime, hits and final x',hits,targets[0].x)
} finally {sim.dispose()}
