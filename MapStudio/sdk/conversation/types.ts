import type {AuthorScope,Op,Reference,Selection,View,World} from '../index.js'

export type TurnInput={
  /** Only the confirmed snapshot. A draft must come through previous. */
  world:World
  request:string
  view?:View
  selection?:Selection
  refs?:Reference[]
  scope?:AuthorScope
  roadCount?:number
  planBoard?:string
  previous?:{turn:TurnResult,index:number,status:'preview'|'approved'|'discarded'|'question'}
}

export type Candidate={
  /** Replay as ONE transaction on the original confirmed head. */
  ops:Op[]
  summary:string
  checks:{walks:number,notes:string[]}
  model?:string
}
export type Reading={
  intent:string[]
  assumptions:string[]
  missing:string[]
  ambiguities:string[]
  preserve:{ids:string[],rules:string[]}
  evidence:string[]
}
export type TurnResult=Reading & (
  | {kind:'candidates',candidates:Candidate[],question?:never}
  | {kind:'question',question:string,answer?:'selection',candidates:[]}
  | {kind:'discard',question?:never,candidates:[]}
)
