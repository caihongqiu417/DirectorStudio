import {adjustWalk} from '../edit.mjs'
import {optionsFor as stepOptions} from '../step/index.mjs'
import {measure} from './measure.mjs'

export async function signature(source){
  const data=new TextEncoder().encode(JSON.stringify(source))
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),v=>v.toString(16).padStart(2,'0')).join('')
}

export function lateralAxis(source,id){
  const pelvis=i=>source.frames.at(i).actors.find(a=>a.id===id).joints.Pelvis
  const a=pelvis(0),b=pelvis(-1)
  const x=b[2]-a[2],z=a[0]-b[0],n=Math.hypot(x,z)
  return n>1e-6?[x/n,0,z/n]:null
}

export function optionsFor(source){
  if(source?.metadata?.kneeAdjustment)return []
  return stepOptions(source).map(o=>({...o,action:'portguard',label:'贴坡 · 试走两侧',
    note:'按横移距离从近到远试算，比较推箱、脚底和其他接触。确认后另存走位。'}))
}

export function judge(before,after){
  const errors=[]
  if(after.shin>1||after.sole>1||after.shin>=before.shin)errors.push('腿脚目标穿入仍大')
  if(after.pad>.2||after.shaft>.2)errors.push('受力后碰撞体仍穿箱')
  if(after.support>.01||after.footBelow>Math.min(2,before.footBelow+.1))errors.push('支撑高度或脚掌穿地超限')
  if(['heelDrift','toeDrift'].some(k=>after[k]>Math.min(1.5,before[k]+.1)))errors.push('支撑滑动增加')
  if(after.heelError>5||after.stanceError>Math.min(2.5,before.stanceError+.15))errors.push('脚跟偏离动作')
  if(after.contacts.join('\n')!==before.contacts.join('\n')||after.gate!==before.gate||after.cloth!==before.cloth)
    errors.push('引入或丢失其他实体接触')
  if(!!before.hits!==!!after.hits)errors.push('推箱接触改变')
  if(!!before.wet!==!!after.wet||!!before.boxWet!==!!after.boxWet)errors.push('涉水状态改变')
  if(after.boxLowest<before.boxLowest-.03)errors.push('道具高度异常')
  return errors
}

async function offer(original,next,info){
  const copy=structuredClone(next)
  const prior=await signature(original),result=await signature(copy)
  let state='pending'
  async function swap(current,from,to,expected,project){
    if(state!==from||await signature(current)!==expected||state!==from)throw Error('工程或确认状态已变化，请重新试算')
    state=to
    return structuredClone(project)
  }
  const preview={...info,project:structuredClone(copy),signature:prior,candidate:result}
  // Local session handles never cross the worker boundary. A host receiving
  // the plain report must check both signatures before approving the preview.
  return Object.defineProperties(preview,{
    approve:{value:async current=>{
      if(await signature(preview.project)!==result)throw Error('预览内容已变化')
      return swap(current,'pending','accepted',prior,copy)
    }},
    undo:{value:current=>swap(current,'accepted','undone',result,original)}
  })
}

export async function tryGuard(source,options,open,progress=()=>{}){
  const {id,boxId,signature:expected,stepMM=10,maxMM=80}=options
  const original=structuredClone(source)
  if(!expected||await signature(original)!==expected)throw Error('原工程签名不符，请重新读取')
  if(!optionsFor(original).some(o=>o.id===id&&o.boxId===boxId))throw Error('请选择已绑定腿脚且没有额外步态修正的演员与箱体')
  if(!Number.isInteger(stepMM)||!Number.isInteger(maxMM)||stepMM<1||maxMM<stepMM||maxMM>300)throw Error('请检查横移步长和上限')
  const [x,y,z]=options.axis??lateralAxis(original,id)??[],length=Math.hypot(x,z)
  if(!Number.isFinite(length)||length<1e-6||y!==0)throw Error('请指定水平横移轴')
  const axis=[x/length,0,z/length]
  const solve=(t,mm)=>measure(t,{id,boxId},open,tick=>progress(mm,tick))
  const before=solve(original,0),attempts=[],info={before,axis,attempts,stepMM,maxMM}
  if(before.shin<=10)return {...info,note:'没有超过 10 毫米的小腿穿箱，保留原走位。'}
  for(let mm=stepMM;mm<=maxMM;mm+=stepMM){
    const accepted=[]
    for(const delta of [mm,-mm]){
      const offset=axis.map(v=>v*delta/1000)
      let trial
      try{trial=adjustWalk(original,{id,value:offset})}
      catch(e){attempts.push({delta,offset,rejected:[e.message]});continue}
      delete trial.metadata.walkChoices
      const after=solve(trial,delta),rejected=judge(before,after)
      attempts.push({delta,offset,after,rejected})
      if(!rejected.length)accepted.push({trial,delta,offset,after})
    }
    if(accepted.length){
      accepted.sort((a,b)=>a.after.shin-b.after.shin)
      const {trial,delta,offset,after}=accepted[0]
      trial.metadata.portGuard={previous:expected,id,boxId,offset,stepMM,before,after}
      return offer(original,trial,{...info,delta,offset,after,
        note:'横移 '+mm+' 毫米。请对比箱子去向、涉水时长与脚底，确认后另存。'})
    }
  }
  return {...info,note:'试算范围内没有通过复核的走位，保留原工程。'}
}
