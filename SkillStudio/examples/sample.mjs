import {readFile} from 'node:fs/promises'
import {createRuntime,timeline,actionDuration,projectSchema,buildSequence,readPack,exportPack} from '@skillstudio/sdk'
const bytes=await readFile(new URL(import.meta.resolve('@skillstudio/sdk/runtime.wasm')))
const runtime=await createRuntime(bytes)
const input=process.argv[2]??new URL('./02-linked.skillproject',import.meta.url)
const raw=await readFile(input)
const project=String(input).endsWith('.skillpack')?(await readPack(raw,bytes)).project:projectSchema.parse(JSON.parse(raw.toString()))
const {actors,aim,fps,skills}=project
const skill=skills.find(s=>s.id===process.argv[3])??(!process.argv[3]&&skills[0])
if(!skill)throw Error('没有找到指定的技能编号')
const actor=actors[0]
const origin={...actor.pos,y:actor.pos.y+actor.height*.7}
const time=Number(process.argv[4]??2)
const single=runtime.sample(skill,actors,time,origin,aim)
const sequence=buildSequence(runtime,skills,skill.id,actors,()=>({origins:[origin],aim}))
const pack=await exportPack(project,bytes)
const {manifest}=await readPack(pack,bytes)
console.log(JSON.stringify({caster:actor.id,id:skill.id,actionSeconds:actionDuration(skill),
  ...timeline(skill,actors,aim,origin),time,frame:Math.round(time*fps),fps,
  singleContacts:single.contacts,sequence:sequence.casts.map(c=>[c.skill.id,c.start]),
  states:sequence.sample(time).statuses,sha256:manifest.sha256},null,2))
