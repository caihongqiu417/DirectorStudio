import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import type {Project} from '../../sdk/document.js'
import type {Runtime} from '../../sdk/runtime.js'
import {play} from '../slotcheck/fixtures.js'

type Performance=ReturnType<typeof play>
export const hash=(bytes:string|Uint8Array)=>createHash('sha256').update(bytes).digest('hex')

function mechanics(seq:Performance,time:number){
  const f=seq.sample(time)
  return {actor:f.actor?.skill.id,contacts:f.contacts,statuses:f.statuses,motion:f.motion,
    layers:f.layers.map(l=>({id:l.cast.skill.id,time:l.time,frame:l.frame}))}
}

export function trace(runtime:Runtime,p:Project,entry:string){
  const original=structuredClone(p)
  const seq=play(runtime,p,entry)
  const castLog=seq.casts.map(c=>({id:c.skill.id,start:c.start,span:c.span,passive:c.passive,
    release:c.skill.release,area:c.skill.area,range:c.skill.range,radius:c.skill.radius,
    targets:c.targets,contacts:c.contacts,aim:c.aim,origins:c.origins,actors:c.actors,behavior:c.behavior}))
  const times=new Set<number>()
  for(let i=0;i<=Math.ceil(seq.span*p.fps);i++)times.add(i/p.fps)
  for(const c of seq.casts){
    for(const at of [c.start,c.start+c.skill.release,c.start+c.span,...c.contacts.map(hit=>c.start+hit.time)]){
      for(const dt of [-1e-6,0,1e-6])if(at+dt>=0)times.add(at+dt)
    }
  }
  const samples=[...times].sort((a,b)=>a-b).map(time=>({time,sha:hash(JSON.stringify(mechanics(seq,time)))}))
  for(let i=samples.length-1;i>=0;i--){
    assert.equal(hash(JSON.stringify(mechanics(seq,samples[i].time))),samples[i].sha,'回拖时间 '+samples[i].time)
  }
  assert.deepEqual(p,original,'采样写回了工程')
  return {entry,span:seq.span,last:seq.last,reason:seq.reason,castLog,samples}
}

export function compare(expected:ReturnType<typeof trace>,actual:ReturnType<typeof trace>){
  const {samples:before,...base}=expected
  const {samples:after,...current}=actual
  assert.deepEqual(current,base,'动作、接触或执行时刻变化')
  assert.equal(after.length,before.length)
  for(let i=0;i<before.length;i++)assert.deepEqual(after[i],before[i],'采样时间 '+before[i].time+' 秒')
}
