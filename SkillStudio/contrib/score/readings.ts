import {Session,modify,pt} from '../../sdk/document.js'
import {edit} from './example.js'
import type {Input} from './schema.js'

/** 同一芯片、站位和舞台。改变空手起势、收势、声音和主次配色。 */
export function readings(){
  return (['flow','hold'] as const).flatMap((name,i)=>{
    const session=new Session(edit().project)
    const values=i===0?
      {action:'gather',hand:'left',power:.8,release:.5,recovery:.6,color:'#79f2e4',sound:'glass'} as const:
      {action:'cast',hand:'center',power:1.35,release:1,recovery:1.05,color:'#ffab5e',sound:'pulse'} as const
    session.propose(modify(session.current,'seed',{...values,range:4}))
    session.accept()
    const project=session.accepted
    session.propose({...project,actors:project.actors.map((a,j)=>j?{...a,pos:pt(1.85,-2.35)}:a)})
    session.accept()
    const inputs:Input[]=[{frame:60,kind:'key',name:'Q'}]
    const rows=[
      {name:String(name),project,inputs,views:['fixed','single','stack']},
      {name:name+'-miss',project:session.accepted,inputs,views:['stack']}
    ]
    if(!i)rows.push({name:'cut',project,inputs:[{frame:45,kind:'key',name:'X'},...inputs],views:['stack']})
    return rows
  })
}
