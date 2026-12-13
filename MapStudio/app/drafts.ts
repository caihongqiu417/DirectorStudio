import type {Op,Session,World,Proposal} from '../sdk/index.js'
import type {TurnResult,TurnInput} from '../sdk/conversation/index.js'
import {layout,type Layout} from './variations.js'

type Answer=Extract<TurnResult,{kind:'candidates'}>
export type Option={label:string,ops:Op[],details:string[],facts?:string[],origin?:{turn:Answer,index:number},layout?:Layout}
type Source={session:Session,base:number,world:World}
export function head(session:Session):Source{return {session,base:session.revision,world:session.world}}
export function current(x:Source,s:Session){
  return s===x.session&&s.world===x.world&&s.revision===x.base
}
export type Round=Source&{
  title:string,options:Option[],index:number,parent?:Round,replay?:TurnInput
}
export type Prompt=Source&{turn:Extract<TurnResult,{kind:'question'}>,request:string}
export type Context=Source&{previous:NonNullable<TurnInput['previous']>}

export function dialogue(session:Session,title:string,turn:Answer,parent?:Round,input?:TurnInput):Round{
  const options=turn.candidates.map(({summary,model,ops,checks},index):Option=>{
    const measure=model&&!parent?layout(ops,session.world.terrain.span):undefined
    return {label:measure?.measure||summary,ops,details:checks.notes,origin:{turn,index},layout:measure}
  })
  const replay=input&&!parent&&!input.previous&&!input.selection?.stroke&&options.every(o=>o.layout)?input:undefined
  return {...head(session),title,options,index:0,parent,replay}
}

/** Replay complete alternatives against one confirmed snapshot. A failed
 * render restores the exact old operations with a fresh approval token.
 * Never use discard/approve to navigate between options. */
export async function switchDraft(session:Session,prior:Proposal,before:Op[],next:Op[],title:string,
  render:()=>Promise<void>,bind:(p:Proposal)=>void){
  if(session.preview!==prior||prior.mode!=='edit')throw Error('预览已变化，请重新选择。')
  const p=session.propose(next,title,prior.base)
  bind(p)
  try{await render()}
  catch(error){
    if(session.preview===p){
      bind(session.propose(before,prior.label,prior.base))
      await render()
    }
    throw error
  }
}
