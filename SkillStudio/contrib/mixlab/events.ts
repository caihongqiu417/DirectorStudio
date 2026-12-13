import type {Cast, Sequence} from '../../sdk/kit.js'

/** 绝对起点和局部发音时长均为秒。源可保留超出 duration 的尾音。 */
export interface MixEvent {
  kind:string
  time:number
  duration:number
  seed:number
  volume?:number
  pan?:number
}
export interface CastEvent extends MixEvent {
  skillId:string
  sound:Exclude<Cast['skill']['sound'],'off'>
  volume:number
  shot?:number
  target?:number
}

function seedOf(key:string){
  let h=2166136261
  for(let i=0;i<key.length;i++)h=Math.imul(h^key.charCodeAt(i),16777619)
  return h>>>0
}

/** 只读已展开的施法。不可把技能列表、图的边、逐帧重复呈现的 contacts 当作触发器。 */
export function eventsFromSequence(sequence:Pick<Sequence,'casts'>|readonly Cast[]):CastEvent[]{
  const events:CastEvent[]=[]
  const casts='casts' in sequence?sequence.casts:sequence
  for(const cast of casts){
    const {skill:s,start,behavior,targets}=cast
    const {sound,volume}=s
    if(sound==='off'||volume<=0||cast.span<=0)continue
    const emit=(kind:string,local:number,duration:number,shot?:number,target?:number)=>{
      if(local>cast.span+1e-9||duration<=0)return
      const seed=seedOf([s.id,kind,shot,target].join('|'))
      events.push({kind,time:start+local,duration,seed,skillId:s.id,volume,sound,
        ...(shot===undefined?{}:{shot}),...(target===undefined?{}:{target})})
    }
    if(behavior){
      if(behavior.kind==='delay'||!targets?.length)continue
      if(behavior.kind==='shield')emit('shield',0,behavior.duration)
      else if('distance' in behavior&&(behavior.distance>0||behavior.kind==='launch'&&behavior.height>0))
        emit('dash',0,behavior.duration)
      continue
    }
    emit('charge',0,s.release)
    const area=s.pattern==='field'||s.pattern==='sweep'
    for(let shot=0;shot<s.count;shot++){
      const at=s.release+shot*s.interval
      const contacts=cast.contacts.filter(c=>c.shot===shot).sort((a,b)=>
        a.time-b.time||Number(!!a.secondary)-Number(!!b.secondary)||a.target-b.target)
      emit('release',at,.52,shot)
      if(s.pattern==='field')emit('field',at,s.duration,shot)
      if(!area&&contacts.length&&contacts[0].time>at)
        emit('flight',at,contacts[0].time-at,shot)
      // 范围命中和主接触可能同秒。主目标免疫时仍保留第一名有效对象。
      // 折返沿途可能多次真正接触，不能按 shot 全局去重。
      let previous=-Infinity
      for(const c of contacts){
        if(c.target<0||c.immune||c.time===previous)continue
        emit('contact',c.time,.78,shot,c.target)
        previous=c.time
      }
      // 近身脉冲空挥有明确时刻。地面落点也用 -1，飞行结束则可能根本没有事件。
      if(area&&contacts.length&&contacts.every(c=>c.target===-1))emit('miss',contacts[0].time,.46,shot)
    }
  }
  return events.sort((a,b)=>a.time-b.time)
}
