import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {homedir} from 'node:os'
import assert from 'node:assert/strict'
import {projectSchema,pt} from '../../sdk/document.ts'
import {createRuntime} from '../../sdk/runtime.ts'
import {nearestOpponent} from '../../sdk/combat.ts'
import {buildSequence} from '../../sdk/kit.ts'
import {facingDuration,facingYaw} from './index.ts'

const out=join(homedir(),'Documents/SkillStudioDev/loadout/facing')
const p=projectSchema.parse(JSON.parse(await readFile(join(out,'cross.skillproject'),'utf8')))
const runtime=await createRuntime(await readFile('public/runtime.wasm'))
const dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z)
const face=(a,b)=>Math.atan2(b.x-a.x,b.z-a.z)
const deg=180/Math.PI
const result={cases:0,turns:0,maxStep:{24:0,30:0,60:0},maxLandingError:0,maxShift:0,flippedTies:0}

for(const fps of [24,30,60]){
  for(const [cx,cz] of [[0,0],[3.4,-3.15],[-5.71,4.52]]){
    for(let n=0;n<24;n++){
      const yaw=n*Math.PI/12
      const a=pt(cx-1.59*Math.sin(yaw),cz-1.59*Math.cos(yaw)),b=pt(cx,cz)
      const actors=p.actors.map((actor,i)=>({...actor,pos:i?b:a}))
      const seq=buildSequence(runtime,p.skills,p.skills[3].id,actors,(s,t,list)=>({
        origins:p.graph.behaviors[s.id]?[]:[list[0].pos],aim:nearestOpponent(list).pos
      }),p.graph.edges,p.graph.behaviors)
      assert.equal(seq.casts.length,4)
      const end=seq.sample(seq.span).motion[0].pos
      result.maxLandingError=Math.max(result.maxLandingError,dist(end,a))
      for(const i of [0,2]){
        const move=seq.casts[i],hit=seq.casts[i+1]
        const from=face(move.actors[0].pos,move.aim),to=face(hit.actors[0].pos,hit.aim)
        const d=facingDuration(from,to),lead=Math.min(.9*move.behavior.duration,.875*d)
        const start=hit.start-lead
        assert.ok(Math.abs(d-.36)<1e-9)
        assert.ok(hit.contacts.some(c=>c.target===actors[1].id))
        const t=hit.start
        const before=seq.sample(t-1e-6).motion[0].pos,after=seq.sample(t+1e-6).motion[0].pos
        result.maxShift=Math.max(result.maxShift,dist(before,after))
        let prev=from
        for(let f=Math.floor(start*fps);f<=Math.ceil((t+hit.skill.release)*fps);f++){
          const angle=facingYaw(from,to,f/fps-start,d)
          result.maxStep[fps]=Math.max(result.maxStep[fps],Math.abs(angle-prev)*deg)
          prev=angle
        }
        assert.ok(Math.abs(Math.sin(prev)-Math.sin(to))<1e-10&&Math.abs(Math.cos(prev)-Math.cos(to))<1e-10)
        if(Math.sign(prev-from)!==Math.sign(to-from))result.flippedTies++
        result.turns++
      }
      result.cases++
    }
  }
}
console.log(result)
await writeFile(join(out,'stress.json'),JSON.stringify(result,null,2))
assert.ok(result.maxLandingError<1e-7&&result.maxShift<1e-6)
assert.ok(result.maxStep[24]<28&&result.maxStep[30]<23&&result.maxStep[60]<12)
assert.equal(result.flippedTies,0)
