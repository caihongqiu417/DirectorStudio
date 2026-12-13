// Run this file from any Node.js project with @director-studio/sdk installed.
import assert from 'node:assert/strict'
import {map,npc,physics,skill,bridge,loadSkillRuntime,createProject,writeProject,readProject} from '@director-studio/sdk'

const runtime=await loadSkillRuntime()
const draft=new map.Session(map.blank('院前排演',347,'yard'))
const road=draft.propose([{op:'insert',node:{id:'lane',name:'院前路',body:{
  kind:'path',points:[[-2,0],[18,0]],width:3,surface:'stone'
}}}],'铺路')
const world=draft.approve(road.id)
const editor=new skill.Session(skill.emptyProject())
editor.propose({...editor.accepted,skills:[{...skill.createSkill('浮云','cloud'),count:1,path:'line',bend:0,lift:0}]})
editor.accept()
const cast=[{id:'west',name:'风'},{id:'east',name:'云'}]
const performance=await npc.compile({cast,...bridge.skillSchedule(editor.accepted.skills,skill.actionDuration)},[
  {actor:'east',target:'west',action:'listen',text:''},
  {actor:'west',target:'east',action:'skill',skill:'cloud',text:''},
  {actor:'east',target:'west',action:'listen',text:''}
],{synthesize:async lines=>lines.map(()=>Buffer.alloc(0))})

// The four files are serialized and reopened before sampling. Each belongs to its original SDK.
const prop={id:'marker',mass:1,position:[0,1,0],shape:{type:'sphere',radius:.1}}
const scene={format:'cine/take@1',fps:performance.fps,
  frames:Array.from({length:performance.frames},()=>({})),systems:{rigid:{gravity:[0,0,0],bodies:[prop]}}}
const bytes=v=>new TextEncoder().encode(JSON.stringify(v))
const project=createProject({title:world.title,fps:performance.fps,timeline:bytes(scene),modules:{
  map:bytes(world),npc:bytes(performance),skill:bytes(editor.accepted),physics:bytes(physics.cloth.project())
}})
const archive=readProject(writeProject(project))
const reopen=name=>JSON.parse(new TextDecoder().decode(archive.modules[name]))
const site=map.compile(map.readWorld(reopen('map')))
const take=npc.validate(reopen('npc'))
const doc=skill.projectSchema.parse(reopen('skill'))

async function run(distance) {
  const nav=map.buildNavigation(site,{worldId:site.world.id,
    markers:[{id:'west',at:[0,0]},{id:'east',at:[distance,0]}],
    links:[{id:'cross',from:'west',to:'east',twoWay:true}]
  },{mode:'links'})
  const route=nav.route('west','east')
  assert.ok(route && map.replayWalk(site,route).maxError<.001)
  const actors=bridge.bindActors(doc.actors,bridge.navigationMarkers(nav),[
    {actorId:'west',entityId:1,markerId:'west'},{actorId:'east',entityId:2,markerId:'east'}
  ])
  const track=bridge.createSkillTrack({skills:doc.skills,actors,runtime,timeline:skill.timeline,
    releasePose({entities}) {
      const {x,y,z}=entities[0].pos
      return {origin:{x,y:y+1,z}}
    }
  })
  const stage=new npc.Stage(track)
  await stage.replace(async()=>take)
  assert.equal(physics.cloth.validate(reopen('physics')).shots.length,4)
  const source=JSON.parse(new TextDecoder().decode(archive.timeline))
  const position=actors.entities.get('east').pos
  source.systems.rigid.bodies[0].position=[position.x,position.y+1,position.z]
  let hit=null, sampled=0
  for(let tick=0;tick<take.frames;tick++){
    stage.tick(tick/take.fps)
    for(const {state,cue} of track.sample(stage.frame)){
      sampled++
      // Contacts persist across frames. The host sends one impulse on first contact.
      if(hit===null && state.contacts.some(c=>actors.owners.get(c.target)===cue.target)){
        hit=tick
        source.frames[tick]={events:[{type:'rigid.impulse',body:'marker',impulse:[1,0,0]}]}
      }
    }
  }
  assert.ok(sampled>0)
  const timeline=physics.createTake(source)
  try {
    const last=timeline.at(timeline.length-1)
    const x=frame=>frame.bodies.find(b=>b.id==='marker').position[0]
    const delta=x(last)-x(timeline.at(0))
    if(hit!==null) assert.equal(x(timeline.at(hit-1)),position.x)
    assert.deepEqual(timeline.at(timeline.length-1),last)
    return {distance,fps:take.fps,frames:take.frames,sampled,hit,displacementMetres:delta}
  } finally {timeline.dispose()}
}
const near=await run(3), far=await run(16)
assert.ok(near.hit!==null && near.displacementMetres>0)
assert.ok(far.hit===null && far.displacementMetres===0)
console.log(JSON.stringify({near,far},null,2))
