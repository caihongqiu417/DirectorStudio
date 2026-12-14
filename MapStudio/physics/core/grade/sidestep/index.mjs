import {adjustWalk} from '../edit.mjs'
import {signature} from '../portguard/index.mjs'

export {signature}

// This is a placement preview. A measured offset can miss the prop entirely,
// and must not be presented as an accepted candidate from the route search.
export async function previewSidestep(source,{id,offset,signature:expected}){
  const original=structuredClone(source)
  if(!expected||await signature(original)!==expected)throw Error('原始走位摘要不符')
  if(!Array.isArray(offset)||offset.length!==3||!offset.every(Number.isFinite)||offset[1]!==0)
    throw Error('请传入世界米制的水平位移')
  const meta=original.metadata
  if(!id||meta?.grade?.id!==id||!meta.levelWalk||meta.portGuard||meta.kneeAdjustment||
    meta.stepAdjustment||meta.sidestep)throw Error('请从同一份未调整的贴坡走位预览')
  const project=adjustWalk(original,{id,value:offset})
  delete project.metadata.walkChoices
  project.metadata.sidestep={status:'preview',source:expected,id,offset:[...offset],unit:'m'}
  const errors={}
  for(const [t,frame] of project.frames.entries()){
    const pose=f=>f.actors.find(a=>a.id===id).joints
    const a=pose(original.frames[t]),b=pose(frame)
    for(const k of ['Pelvis','LeftFoot','RightFoot','LeftToes','RightToes']){
      const record=errors[k]??={horizontalMM:0,heightMM:0}
      const diff=a[k].map((v,i)=>1000*(b[k][i]-v-offset[i]))
      if(!diff.every(Number.isFinite))throw Error('演员坐标无效')
      record.horizontalMM=Math.max(record.horizontalMM,Math.hypot(diff[0],diff[2]))
      record.heightMM=Math.max(record.heightMM,Math.abs(diff[1]))
    }
  }
  if(errors.Pelvis.horizontalMM>1e-5)throw Error('骨盆实际走位与请求不符')
  return {project,errors,signature:expected,candidate:await signature(project)}
}
