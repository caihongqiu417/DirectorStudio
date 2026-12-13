import type {Skill, Entity, Shot, Contact, Status, Frame, Point} from './model.js'
import {nearestOpponent} from './combat.js'

export interface Runtime {
  /** time 从起势计秒。origin 及 entities 是首发时的挂点和角色快照。
   * origins[i] 可按发射顺序覆盖第 i 发的世界空间挂点，含演员自身位移。 */
  sample(skill:Skill,entities:Entity[],time:number,origin:Point,aim:Point,origins?:Point[]): Frame
}

// Mirrors native/skill.h ABI 1. Every pointer and count is private to this
// instance. No typed array or wasm-backed object escapes a sample call.
interface Kernel extends WebAssembly.Exports {
  memory:WebAssembly.Memory
  sk_abi():number
  sk_input():number
  sk_entities():number
  sk_output():number
  sk_motion():number
  sk_sample_motion(input:number,entities:number,count:number,time:number,frame:number,motion:number):number
  sk_origins():number
  sk_sample_origins(input:number,entities:number,count:number,time:number,frame:number,
    motion:number,origins:number,originCount:number):number
  sk_sample(input:number,entities:number,count:number,time:number,frame:number):number
}
const targets=['enemy','ally','self','ground']
const orders=['nearest','farthest','cluster']
const paths=['line','arc','home','return','orbit']
const effects:Skill['effect'][]=['freeze','slow','root','silence','haste','none']
const shotBytes=2976, contactBytes=48, statusBytes=32
function int32(n:number) {
  if(!Number.isInteger(n)||n< -2147483648||n>2147483647)throw Error('需要 32 位整数')
  return n
}

/** Pass WASM bytes from a local file in Node or when bundling the SDK.
 * Without bytes the browser loads the module alongside the workbench. */
export async function createRuntime(bytes?:ArrayBuffer|Uint8Array):Promise<Runtime> {
  if(!bytes){
    const response=await fetch('./runtime.wasm')
    if(!response.ok)throw Error('读取技能内核失败 '+response.status)
    bytes=await response.arrayBuffer()
  }
  const {instance}=await WebAssembly.instantiate(new Uint8Array(bytes))
  const k=instance.exports as Kernel
  if(k.sk_abi()!==1)throw Error('技能内核与 SDK 的版本不一致')
  const input=k.sk_input(),actors=k.sk_entities(),out=k.sk_output()
  const movement=k.sk_motion?.()
  const shotsAt=out+16,contactsAt=shotsAt+32*shotBytes,statusesAt=contactsAt+32*65*contactBytes
  const memory=new DataView(k.memory.buffer)
  const i=(p:number)=>memory.getInt32(p,true)
  const f=(p:number)=>memory.getFloat64(p,true)
  const point=(p:number):Point=>({x:f(p),y:f(p+8),z:f(p+16)})
  const write=(p:number,v:Point)=>{
    memory.setFloat64(p,v.x,true)
    memory.setFloat64(p+8,v.y,true)
    memory.setFloat64(p+16,v.z,true)
  }
  return {sample(s,entities,time,origin,aim,origins) {
    if(!entities.length||entities.length>64)throw RangeError('每次释放需要 1 至 64 名角色，第一位是施法者')
    const path=s.pattern==='sweep'?5:s.pattern==='field'?6:paths.indexOf(s.path)
    const zone=s.pattern==='field'?s.zone:undefined
    const enums=[zone?3:targets.indexOf(s.target),orders.indexOf(s.sort),path,
      effects.indexOf(s.effect),int32(s.count),int32(s.stacks)]
    enums.forEach((value,j)=>memory.setInt32(input+4*j,value,true))
    const values=[s.release,s.interval,s.range,s.bend,s.lift,s.speed,s.radius,s.area,s.duration,s.trail]
    values.forEach((value,j)=>memory.setFloat64(input+24+8*j,value,true))
    write(input+104,origin)
    write(input+128,zone??aim)
    // 保留 WASM 的空间判定和原始实体顺序。单体普攻只将一个目标交给扇区。
    const single=s.melee&&s.melee.kind!=='sweep'&&s.pattern==='sweep'
    const target=single?nearestOpponent(entities,aim,s.area):undefined
    for(let j=0;j<entities.length;j++){
      const a=entities[j],p=actors+80*j
      memory.setInt32(p,int32(a.id),true)
      memory.setInt32(p+4,int32(single&&a!==target?entities[0].team:a.team),true)
      memory.setInt32(p+8,a.immune?1:0,true)
      write(p+16,a.pos)
      write(p+40,a.velocity)
      memory.setFloat64(p+64,a.radius,true)
      memory.setFloat64(p+72,a.height,true)
    }
    let code:number
    if(origins?.length){
      if(!k.sk_origins)throw Error('当前内核不支持逐发挂点，请更新 runtime.wasm')
      if(origins.length>32)throw RangeError('最多提供 32 个逐发挂点')
      const sockets=k.sk_origins()
      for(let j=0;j<origins.length;j++)write(sockets+j*24,origins[j])
      code=k.sk_sample_origins(input,actors,entities.length,time,out,movement,sockets,origins.length)
    }else code=movement?k.sk_sample_motion(input,actors,entities.length,time,out,movement)
      :k.sk_sample(input,actors,entities.length,time,out)
    if(code===2)throw RangeError('角色编号重复或角色数据无效')
    if(code!==0)throw RangeError('技能采样参数无效或超出内核限制')
    const shots:Shot[]=[],tails:Shot[]=[],contacts:Contact[]=[],statuses:Status[]=[]
    for(let j=0;j<i(out);j++){
      const p=shotsAt+shotBytes*j,trail:Point[]=[]
      for(let n=0;n<i(p+8);n++)trail.push(point(p+48+n*24))
      const shot={id:i(p),target:i(p+4),pos:point(p+16),progress:f(p+40),trail}
      if(i(p+12))tails.push(shot)
      else shots.push(shot)
    }
    for(let j=0;j<i(out+4);j++){
      const p=contactsAt+contactBytes*j
      contacts.push({shot:i(p),target:i(p+4),immune:!!i(p+8),secondary:!!i(p+12),pos:point(p+16),time:f(p+40)})
    }
    for(let j=0;j<i(out+8);j++){
      const p=statusesAt+statusBytes*j
      statuses.push({target:i(p),effect:effects[i(p+4)],stacks:i(p+8),active:!!i(p+12),start:f(p+16),end:f(p+24)})
    }
    const result:Frame={shots,tails,contacts,statuses}
    if(movement)result.motion=entities.map((actor,j)=>{
      const p=movement+56*j
      return {target:actor.id,pos:point(p),velocity:point(p+24),distance:f(p+48)}
    })
    return result
  }}
}
