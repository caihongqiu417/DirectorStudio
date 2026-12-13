// Run inside the standalone @skillstudio/sdk package after installation.
import {readFile} from 'node:fs/promises'
import {buildSequence,createRuntime,nearestOpponent,projectSchema} from '@skillstudio/sdk'
const engine=await createRuntime(await readFile(new URL(import.meta.resolve('@skillstudio/sdk/runtime.wasm'))))
for(const name of ['12-basic-combo','13-fighter','14-fighter-miss']){
  const raw=await readFile(new URL('./'+name+'.skillproject',import.meta.url),'utf8')
  const p=projectSchema.parse(JSON.parse(raw))
  const take=buildSequence(engine,p.skills,p.skills[0].id,p.actors,(skill,start,actors)=>{
    // The app samples the actual skeleton. This headless example only needs a facing point.
    const origin={...actors[0].pos,y:actors[0].pos.y+1}
    return {origins:[origin],aim:skill.melee?nearestOpponent(actors)?.pos??p.aim:p.aim}
  },p.graph.edges,p.graph.behaviors)
  console.log(name,take.casts.map(c=>[c.skill.name,+c.start.toFixed(3)]),
    take.sample(take.span).contacts.filter(c=>!c.immune&&c.target>0).map(c=>[c.target,+c.time.toFixed(3)]))
}
