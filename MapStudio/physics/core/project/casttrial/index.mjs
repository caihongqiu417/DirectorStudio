import {sha,bytesOf,copyArchive,readPack} from '../pack.mjs'
import {rehearse} from '../exchange/index.mjs'
import {handover} from '../castinput/index.mjs'

const need=(value,msg)=>{if(!value)throw Error(msg)}
const axes=['x','y','z']
const values=p=>axes.map(k=>p?.[k])
const vector=a=>Object.fromEntries(axes.map((k,i)=>[k,a[i]]))

// A hypothesis for an opposed two-sided pinch. This is not a mesh normal query.
export function opposed(cue){
  need(cue.separateGrips===true,'需要两个独立握点')
  const out=structuredClone(cue)
  for(const role of ['giver','receiver']){
    need(['Palm','Thumb','Index'].every(k=>!cue[role+k+'Socket'])&&
      values(cue[role+'GripNormal']).every(x=>x===0),'已有握面或插槽，保留原设置')
  }
  const a=values(cue.gripLocal),b=values(cue.receiverGripLocal)
  need([...a,...b].every(Number.isFinite),'握点坐标缺失')
  const v=a.map((x,i)=>x-b[i]),length=Math.hypot(...v)
  need(Number.isFinite(length)&&length>1e-6,'握点太近，无法推断朝向')
  out.giverGripNormal=vector(v.map(x=>x/length))
  out.receiverGripNormal=vector(v.map(x=>-x/length))
  return out
}

export async function propose({pack,receipt,files,counts},target){
  need(pack.signature===receipt.copy&&await sha(pack.bytes)===receipt.copy,'输入已改变')
  const current=await readPack(pack.bytes)
  const doc=current.doc,timing=handover(doc)
  if(target){
    need(counts.frames.length===0&&counts.intervals.length>0,'只处理整帧无穿插的帧间问题')
    const result=await rehearse(current.bytes,receipt,{...files,target})
    for(const k of result.track.keys)need(k.tick<timing.cut?!k.give.active:!k.take.active,'只允许调整空手')
    return {...result,mode:'free',ticks:result.track.keys.map(k=>k.tick)}
  }
  need(counts.frames.length,'未发现整帧问题')
  doc.handoffs[0]=opposed(doc.handoffs[0])
  const bytes=await copyArchive(current,doc)
  return {mode:'axis',bytes,signature:await sha(bytes),ticks:[],token:await sha(bytesOf(doc.handoffs[0]))}
}
