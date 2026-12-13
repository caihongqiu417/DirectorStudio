import {map,npc,physics,skill,bridge,createProject,readProject,writeProject,loadSkillRuntime} from '@director-studio/sdk'
import type {ModuleId} from '@director-studio/sdk/project'

const site: map.World = map.blank('客户工程',9,'site')
const worldBytes = new TextEncoder().encode(JSON.stringify(site))
const active: ModuleId = readProject(writeProject(createProject({modules:{map:worldBytes}}))).active
const runtime: skill.Runtime = await loadSkillRuntime()
const spell = skill.createSkill('浮云','cloud')
const cast = [{id:'a',name:'风'}, {id:'b',name:'云'}]
const script = {cast,...bridge.skillSchedule([spell])}
const take = await npc.compile(script, [{actor:'a',target:'b',action:'skill',skill:spell.id,text:''}],
  {synthesize: async () => [Buffer.alloc(0)]})
const timeline = physics.createTake({format:'cine/take@1',fps:take.fps,frames:[{}]})
try {
  console.log(active, typeof runtime.sample, timeline.at(0).tick)
} finally {
  timeline.dispose()
}
