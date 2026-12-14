import {extract} from '../../placement/index.mjs'
import {signature} from '../../portguard/index.mjs'

export async function sampleRig(take,{signature:expected,id,boxId},open){
  const input=structuredClone(take)
  if(!expected||await signature(input)!==expected)throw Error('输入摘要不符')
  const {grade}=input.metadata
  if(grade.id!==id||!grade.supports.length)throw Error('缺少贴坡演员的支撑记录')
  const proxies=input.systems.rigid.proxies.filter(p=>p.actor===id)
  const rows=[],tl=open(input)
  try{
    for(let t=0;t<tl.length;t++){
      const f=tl.at(t)
      const {legs,box}=extract(f,{id,boxId})
      const actor=f.actors.find(a=>a.id===id)
      const r=f.channels.rigid
      const contacts=r.contacts.filter(c=>[c.a,c.b].includes(boxId)&&proxies.some(p=>[c.a,c.b].includes(p.id)))
      for(const side of ['Left','Right']){
        const heel=r.proxies.find(p=>p.actor===id&&p.joint===side+'Foot')
        legs[side].foot=heel.position
        legs[side].support=grade.supports.some(c=>c.side===side&&t>=c.start&&t<=c.end)
      }
      rows.push(structuredClone({tick:t,joints:actor.joints,legs,box,contacts}))
    }
  }finally{tl.dispose()}
  return {source:expected,id,boxId,fps:take.fps,frames:rows}
}
