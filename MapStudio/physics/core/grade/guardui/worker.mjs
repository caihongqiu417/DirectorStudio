import {signature,tryGuard} from '../portguard/index.mjs'
import {createTake} from '../../take.mjs'
import {renderStage,stageSystems} from '../../project/landing/runtime.mjs'

// No approval functions, undo history, or absolute paths cross the worker boundary.
export async function previewGuard(source,request,R,send){
  const prior=await signature(source)
  const options={id:request.id,boxId:request.boxId,signature:prior}
  if(request.direction==='x')options.axis=[1,0,0]
  else if(request.direction==='z')options.axis=[0,0,1]
  else if(request.direction!=='auto')throw Error('请选择横移方向')
  const start=performance.now()
  const preview=await tryGuard(source,options,t=>createTake(t,stageSystems(R)),(delta,tick)=>{
    if(tick%8===0)send({progress:tick+1,stage:delta===0?'原走位':'横移 '+(delta>0?'+':'')+delta+' 毫米'})
  })
  const {project,before,after,note,candidate}=preview
  if(!project){
    const measured=preview.attempts.filter(a=>a.after&&a.rejected.length)
    const closest=measured.sort((a,b)=>a.after.shin-b.after.shin)[0]
    const reason=closest?'小腿穿入最少的一次也未通过。'+closest.rejected.join('，')+'。':''
    return {unchanged:note+reason}
  }
  if(await signature(project)!==candidate||preview.signature!==prior)throw Error('试走记录已改变')
  const result=await renderStage(project,R,progress=>send({progress,stage:'复核试走'}))
  if(await signature(project)!==candidate)throw Error('复核后走位已改变')
  result.ms=performance.now()-start
  const info='小腿目标穿入 '+before.shin.toFixed(2)+' → '+after.shin.toFixed(2)+' 毫米。箱子水平位移 '+
    before.travel.toFixed(1)+' → '+after.travel.toFixed(1)+' 毫米。箱子入水 '+before.boxWet+' → '+
    after.boxWet+' 帧。推箱 '+before.hits+' → '+after.hits+' 帧。'
  return {result,trial:{project,signature:prior,candidate,note:note+info}}
}
