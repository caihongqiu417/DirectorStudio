import {pressure,balance} from './balance.mjs'
import {signature} from '../portguard/index.mjs'
export {signature}

const check=(ok,why)=>{if(!ok)throw Error(why)}

export async function legclear(source,raw,request){
  const {id,boxId,signature:expected,proof,...options}=structuredClone(request)
  const take=structuredClone(source),measured=structuredClone(raw)
  check(expected&&proof&&await signature(take)===expected&&measured.source===expected&&
    await signature(measured)===proof,'原始工程或受力回放摘要不符')
  check(measured.id===id&&measured.boxId===boxId&&measured.frames.length===take.frames.length&&
    measured.fps===take.fps&&take.metadata.grade.id===id&&take.metadata.grade.supports?.length&&
    !take.metadata.legclear&&take.frames.every(f=>f.actors?.length===1&&f.actors[0].id===id&&
      !f.events?.length&&!f.actors[0].hands),'需要单人贴坡步行、原始箱轨和完整承重段')
  const {shifts,rows}=pressure(take,measured,options)
  if(!rows.length)return {previewOnly:true,note:'支撑期没有达到修正条件，保留原件'}
  const project=balance(take,id,shifts)
  project.metadata.legclear={source:expected,proof,options,rows,shifts}
  check(await signature(source)===expected&&await signature(project.systems)===await signature(take.systems),
    '输入或物理参数发生变化，需重新试算')
  return {previewOnly:true,project}
}
