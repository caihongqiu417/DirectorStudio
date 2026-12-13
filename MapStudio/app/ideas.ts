import {proposeTurn,type TurnInput} from '../sdk/conversation/index.js'
import type {Provider,Selection,Session,View} from '../sdk/index.js'
import {current,dialogue,head,type Context,type Prompt,type Round} from './drafts.js'
import {roadChoices} from './road-choices.js'
import {explore} from './variations.js'

type Input={session:Session,view:View,selection:Selection,request:string,answerByPick?:boolean,provider:Provider,signal:AbortSignal}
type Response={round:Round}|{question:Prompt}|{cancel:true}

/** Transient conversation only. Keep the exact TurnResult identity required
 * by the SDK. No unconfirmed edit is ever smuggled into a saved World. */
export class Ideas {
  active?:Round
  token?:string
  prompt?:Prompt
  private memory?:Context
  focus?:string
  text=''
  private future:Round[]=[]

  get current(){return this.active?.options[this.active.index]}
  get forward(){return this.future.at(-1)}
  get canVary(){return !!this.active?.replay&&this.active.options.length<4}
  begin(round:Round,id:string){
    if(round===this.forward)this.future.pop()
    else if(this.active?.parent===round)this.future.push(this.active)
    else this.future=[]
    this.active=round;this.token=id
    this.prompt=undefined;this.focus=undefined;this.text=''
  }
  finish(session:Session,approved:boolean){
    const active=this.active,origin=this.current?.origin
    this.memory=approved&&origin&&active?.session===session&&session.revision===active.base+1?
      {...head(session),previous:{...origin,status:'approved'}}:undefined
    this.future=[]
    this.active=undefined;this.prompt=undefined;this.token=undefined
    this.focus=undefined;this.text=''
  }
  async request({session,view,selection,request,answerByPick,provider,signal}:Input):Promise<Response>{
    const start=head(session),active=this.active,question=this.prompt
    const old=session.preview,origin=this.current?.origin
    if(old&&(!active||!origin||this.token!==old.id||!current(active,session)))throw Error('请先处理当前预览。')
    let previous:TurnInput['previous']
    if(question&&current(question,session)&&question.turn.answer==='selection'&&(!active||answerByPick))
      previous={turn:question.turn,index:0,status:'question'}
    else if(origin)previous={...origin,status:'preview'}
    else if(this.memory&&current(this.memory,session))previous=this.memory.previous
    const input=active?{ids:this.focus?[this.focus]:[]}:selection
    const query={world:start.world,request,view,selection:input,previous}
    const turn=await proposeTurn(query,provider,signal)
    signal.throwIfAborted()
    if(!current(start,session)||session.preview!==old)throw Error('工程已变化，请重新预览。')
    const label=question&&previous?.status==='question'&&answerByPick?question.request:request
    if(turn.kind==='question')return {question:{...start,turn,request:label}}
    if(turn.kind==='discard')return {cancel:true}
    return {round:dialogue(session,label||'按笔迹试一试',turn,active,query)}
  }

  async another(session:Session,provider:Provider,signal:AbortSignal):Promise<Round>{
    const active=this.active,old=session.preview
    if(!active?.replay||!this.canVary||!old||old.id!==this.token||!current(active,session))
      throw Error('请先回到要比较的预览。')
    const earlier=active.options.map(o=>o.layout!)
    const turn=await proposeTurn(active.replay,explore(provider,earlier),signal)
    signal.throwIfAborted()
    if(active!==this.active||session.preview!==old||!current(active,session))throw Error('预览已变化，请重新试一次。')
    if(turn.kind!=='candidates')throw Error('没找到合适的新摆法，保留当前预览。')
    const fresh=dialogue(session,active.title,turn).options.find(o=>o.layout&&!earlier.some(v=>v.key===o.layout!.key))
    if(!fresh)throw Error('这次摆法跟前面太像了，试试说想换哪里。')
    return {...active,index:active.options.length,options:active.options.concat(fresh)}
  }

  async routes(session:Session,selection:Selection,signal:AbortSignal):Promise<Round>{
    if(session.preview||selection.stroke?.tool!=='line'||selection.stroke.surface)throw Error('先在地上画出想走的路线。')
    const start=head(session)
    const options=await roadChoices({world:start.world,intent:{stroke:selection.stroke.points}},signal)
    signal.throwIfAborted()
    if(!current(start,session)||session.preview)throw Error('工程已变化，请重新画线。')
    return {...start,title:'沿这条线试走',options,index:0}
  }
}
