import {MAX_FRAME,MAX_WORK,type Input,type Score,type ScoreEvent,type ScoreNode,type ScoreOptions,type Subject} from './schema.js'
import type {link} from './validate.js'
import {inOutline,worldAt} from './world.js'

type Task=()=>void
type Scope={cancelled:boolean;parent?:Scope}
type Context={target:number;point?:Input['point'];scope:Scope}
type Waiter={node:Extract<ScoreNode,{op:'wait'|'interrupt'}>;ctx:Context;receive:(e:Input)=>void}
type Flight={event:ScoreEvent;ctx:Context;stop:Task}

export function schedule(graph:Score,options:ScoreOptions,{nodes,edges,diagnostics}:ReturnType<typeof link>){
  const events:ScoreEvent[]=[], scopes:Scope[]=[]
  const jobs=new Map<number,Task[]>(),signals=new Map<number,Input[]>()
  const waiters=new Set<Waiter>(),flights=new Set<Flight>(),marks=new Map<string,ScoreEvent>()
  const world=worldAt(options,graph.fps)
  const caster=world.actors[0]?.id??1
  let now=0,lastJob=0,end=0,work=0,checks=0,node=graph.entry
  function abort(code:string,message:string):never{
    diagnostics.push({severity:'error',code,message,node,frame:now})
    throw new RangeError(message)
  }
  function spend(n=1){
    if((work+=n)>MAX_WORK)abort('budget','执行次数过多，请减少重复次数或并行分支')
  }
  function check(){
    if(++checks>2000000)abort('checks','事件匹配或范围检查过多，请缩短时间窗口')
  }
  function live(scope:Scope){
    for(let s:Scope|undefined=scope;s;s=s.parent){
      check()
      if(s.cancelled)return false
    }
    return true
  }
  function queue(delay:number,ctx:Context,task:Task){
    spend()
    const t=now+delay
    if(t>MAX_FRAME)abort('horizon','超出时间上限，请缩短演出')
    if(!jobs.has(t))jobs.set(t,[])
    jobs.get(t)!.push(()=>{if(live(ctx.scope))task()})
    lastJob=Math.max(lastJob,t)
  }
  function post(e:Input){
    if(!signals.has(e.frame))signals.set(e.frame,[])
    signals.get(e.frame)!.push(e)
  }
  function dispatch(e:Input){
    // 每条信号只交给发送这一刻已登记的接收者。回调新建的等待不能再吃同一个按键。
    const ready:Waiter[]=[]
    for(const w of waiters){
      check()
      const n=w.node
      if(!live(w.ctx.scope)){waiters.delete(w);continue}
      if(n.kind===e.kind&&n.name===e.name&&(n.filter===undefined||subject(n.filter,w.ctx)===e.target))ready.push(w)
    }
    for(const w of ready){
      waiters.delete(w)
      if(live(w.ctx.scope)){node=w.node.id;w.receive(e)}
    }
  }
  function emit(ctx:Context,id:string,channel:ScoreEvent['channel'],name:string,frames=0,extra:Partial<ScoreEvent>={}){
    spend()
    if(now+frames>MAX_FRAME)abort('horizon','事件结束超过时间上限')
    const e:ScoreEvent={id:events.length,frame:now,until:now+frames,node:id,channel,name,target:ctx.target,
      point:ctx.point,...extra}
    events.push(e)
    scopes.push(ctx.scope)
    return e
  }
  function truncate(e:ScoreEvent){
    if(e.until>now){e.plannedUntil??=e.until;e.until=now}
  }
  function cancel(scope:Scope,from:number){
    scope.cancelled=true
    // 只终止这个 body 内仍存续的演出，已写入的印记保留至消费或自然消退。
    for(let i=from;i<events.length;i++)if(events[i].channel!=='mark'&&!live(scopes[i]))truncate(events[i])
    for(const f of flights)if(!live(f.ctx.scope))flights.delete(f)
    for(const w of waiters)if(!live(w.ctx.scope))waiters.delete(w)
  }
  function subject(s:Subject|undefined,c:Context){
    return typeof s==='number'?s:s==='caster'?caster:c.target
  }
  function start(id:string,ctx:Context,back:Task){
    node=id
    const n=nodes.get(id)!
    const target=subject('subject' in n?n.subject:undefined,ctx)
    const current=target===ctx.target?ctx:{...ctx,target,point:undefined}
    function run(port:string,done:Task,c=current,serial=false){
      const list=edges.get(id)!.get(port)??[]
      let count=list.length
      const launch=(key:string)=>queue(0,c,()=>start(key,c,next))
      function next(){
        if(!--count)queue(0,c,done)
        else if(serial)launch(list[list.length-count])
      }
      if(!count)queue(0,c,done)
      else if(serial)launch(list[0])
      else for(const key of list)launch(key)
    }
    const finish=()=>run('done',back)
    const signalContext=(e:Input):Context=>({...ctx,target:e.target??ctx.target,point:e.point})
    switch(n.op){
      case 'parallel':return run('branch',finish)
      case 'sequence':return run('step',finish,ctx,true)
      case 'delay':return queue(n.frames,ctx,finish)
      case 'subgraph':return queue(0,ctx,()=>start(n.entry,ctx,finish))
      case 'repeat':{
        let left=n.count
        for(let i=0;i<n.count;i++)queue(i*n.interval,ctx,()=>run('each',()=>{if(!--left)finish()}))
        return
      }
      case 'cue':{
        const event=emit(current,id,n.channel,n.name,n.frames,{params:n.params})
        if(n.channel!=='trajectory')return queue(n.frames,ctx,finish)
        const flight:Flight={event,ctx,stop(){
          flights.delete(flight)
          truncate(event)
          queue(0,ctx,()=>run('recalled',finish))
        }}
        flights.add(flight)
        return queue(n.frames,ctx,()=>{if(flights.delete(flight))run('arrived',finish)})
      }
      case 'recall':{
        let found=false
        for(const f of flights){
          check()
          if(f.event.name!==n.name||f.event.target!==target||f.event.until<=now)continue
          f.stop()
          found=true
          emit(current,id,'recall',n.name,n.frames,{ref:f.event.id})
        }
        return queue(found?n.frames:0,ctx,()=>run(found?'found':'empty',finish))
      }
      case 'mark':
      case 'detonate':
      case 'if':{
        const key=target+'/'+n.name,old=marks.get(key)
        const count=old&&old.until>now?Number(old.value):0
        if(n.op==='mark'){
          if(old)truncate(old)
          marks.set(key,emit(current,id,'mark',n.name,n.frames,{value:Math.min(999,count+(n.add??1))}))
          return finish()
        }
        const yes=count>=(n.min??1)
        if(yes&&n.op==='detonate'){
          truncate(old!)
          marks.delete(key)
          emit(current,id,'detonate',n.name,0,{value:count})
        }
        return run(yes?'yes':'no',finish)
      }
      case 'message':{
        emit(current,id,'signal',n.name,0,{kind:'message',value:n.value})
        post({frame:now,kind:'message',name:n.name,target,value:n.value,point:current.point})
        return finish()
      }
      case 'wait':{
        const w:Waiter={node:n,ctx,receive(e){
          const port=n.routes?.find(r=>r.value===e.value)?.port??'hit'
          run(port,finish,signalContext(e))
        }}
        waiters.add(w)
        return queue(n.frames,ctx,()=>{if(waiters.delete(w))run('timeout',finish)})
      }
      case 'interrupt':{
        const scope:Scope={parent:ctx.scope,cancelled:false},first=events.length
        const w:Waiter={node:n,ctx,receive(e){
          cancel(scope,first)
          const c=signalContext(e)
          emit(c,id,'interrupt',n.name,0,{kind:n.kind})
          run('interrupted',finish,c)
        }}
        waiters.add(w)
        return run('body',()=>{if(waiters.delete(w))run('complete',finish)},{...ctx,scope})
      }
      case 'zone':{
        const startFrame=now
        const inside=new Set<number>()
        let pending=1
        const next=()=>{if(!--pending)finish()}
        const center=(c:typeof n.center)=>{
          return typeof c==='object'?c:c==='aim'?options.aim!:world.at(subject(c,ctx),now)
        }
        emit(ctx,id,'zone',n.name,n.frames,{point:center(n.center),params:{...(n.radius?{radius:n.radius}:{}),center:typeof n.center==="object"?"point":n.center==="aim"?"aim":subject(n.center,ctx)}})
        const update=()=>{
          node=id
          const offset=now-startFrame,active=offset<n.frames,p=center(n.center)
          for(const a of world.actors){
            check()
            if(n.excludeImmune&&a.immune)continue
            const ally=a.team===world.actors[0].team
            if((n.include==='others'&&a.id===caster)||(n.include==='opponents'&&ally)||(n.include==='allies'&&!ally))continue
            const point=world.at(a.id,now)
            const x=point.x-p.x,z=point.z-p.z
            if(n.outline){checks+=n.outline.length;check()}
            const here=active&&(n.outline?inOutline(n.outline,x,z):Math.hypot(x,z)<=n.radius!+1e-9)
            const send=(kind:'enter'|'leave'|'tick')=>{
              const c={...ctx,target:a.id,point}
              emit(c,id,'signal',n.name,0,{kind})
              post({frame:now,kind,name:n.name,target:a.id,point})
              pending++
              run(kind,next,c)
            }
            if(here&&!inside.has(a.id)){inside.add(a.id);send('enter')}
            if(!here&&inside.delete(a.id))send('leave')
            if(here&&n.every&&offset%n.every===0)send('tick')
          }
          if(active)queue(1,ctx,update)
          else next()
        }
        return update()
      }
    }
  }

  try{
    for(const e of options.inputs??[])post(e)
    const root={target:caster,scope:{cancelled:false}}
    queue(0,root,()=>start(graph.entry,root,()=>{end=now}))
    // 先排完当前帧任务，再依次广播输入。两次广播之间排空当前帧后续任务。
    for(;now<=lastJob;now++){
      let i=0,j=0
      for(;;){
        const task=jobs.get(now)?.[i]
        if(task){i++;task();continue}
        const input=signals.get(now)?.[j]
        if(!input)break
        j++
        dispatch(input)
      }
      jobs.delete(now)
      signals.delete(now)
    }
    for(const e of events)end=Math.max(end,e.until)
  }catch(e){
    if(!diagnostics.some(d=>d.severity==='error'))throw e
  }
  return {events,end}
}
