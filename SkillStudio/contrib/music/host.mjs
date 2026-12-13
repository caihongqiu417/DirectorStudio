// 可选联调。只读宿主的 SDK、WASM 和相邻两条声音线，所有输出仍在本线目录。
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {homedir} from 'node:os'
import assert from 'node:assert/strict'
import {emptyProject,Session,createSkill,modify,pt,projectSchema} from '../../sdk/document.ts'
import {buildSequence} from '../../sdk/kit.ts'
import {createRuntime} from '../../sdk/runtime.ts'
import {eventsFromSequence,mixTimeline} from '../mixlab/index.ts'
import {designSfx,renderSfx} from '../soundfx/index.ts'
import {designMusic,renderMusic,wave} from './index.ts'

const root=join(homedir(),'Documents/SkillStudioDev/contrib/music')
mkdirSync(root,{recursive:true})
const runtime=await createRuntime(readFileSync(new URL('../../public/runtime.wasm',import.meta.url)))
const s=new Session(emptyProject()),[caster,other]=s.current.actors
const skill={...createSkill('拂浪','wave'),pattern:'sweep',count:1,area:2.5,release:1.1,volume:.66}
s.propose({...s.accepted,skills:[skill],actors:[{...caster,pos:pt(0,0)},{...other,pos:pt(0,2)}],aim:pt(0,4)})
s.accept()
s.propose(modify(s.accepted,skill.id,{volume:0}));s.cancel()
assert.equal(s.current.skills[0].volume,.66)
const before=s.accepted
s.propose({...before,actors:[before.actors[0],{...before.actors[1],pos:pt(0,6)}]});s.accept()
const recipe=designMusic('第二段弦乐加强',designMusic('沉稳蓄势'))
const sampleRate=48000,fx=designSfx('蓄力用风，接触用水晶')
for(const [out,p] of [['contact',before],['miss',s.accepted]]){
  const file=join(root,'host-'+out)
  writeFileSync(file+'.skillproject',JSON.stringify(p))
  const project=projectSchema.parse(JSON.parse(readFileSync(file+'.skillproject','utf8')))
  const seq=buildSequence(runtime,project.skills,skill.id,project.actors,(_,__,actors)=>({
    aim:p.aim,origins:[{...actors[0].pos,y:1.1}]}))
  const events=eventsFromSequence(seq)
  assert.ok(events.some(e=>e.kind===out))
  const duration=seq.span
  const music=renderMusic(recipe,events,duration,sampleRate)
  const sfx=events.map(e=>renderSfx(fx,e,sampleRate))
  const result=mixTimeline({sampleRate,events,duration,sfx,music})
  const peak=Math.max(...['left','right'].map(k=>result[k].reduce((v,x)=>Math.max(v,Math.abs(x)),0)))
  assert.ok(peak<=.9)
  assert.equal(result.left.length,Math.round(duration*sampleRate))
  writeFileSync(file+'.wav',wave(result,sampleRate))
  writeFileSync(file+'.music.json',JSON.stringify({recipe,events:events.map(({kind,time,duration,seed})=>({kind,time,duration,seed}))},null,2))
  console.log({out,duration,events:events.map(e=>[e.kind,e.time]),peak})
}
