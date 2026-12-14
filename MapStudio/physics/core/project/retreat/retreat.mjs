import {previewAngle,angleCopy,undoAngle} from '../handle/rotation.mjs'
import {readPack,sha} from '../pack.mjs'

const check=(ok,message)=>{if(!ok)throw new Error(message)}
function nativeEdit(doc,{cueId,actor,side,keys}){
  const cue=doc.handoffs?.find(h=>h.id===cueId)
  const prop=doc.props?.find(p=>p.id===cue?.prop)
  check(cue&&prop&&cue.missOnPurpose&&cue.receiver===actor&&cue.receiverHand===side&&actor!==cue.giver,
    '此方案只调整交接落空后接收方的原手臂')
  check(Array.isArray(keys)&&keys.length>0&&keys.every(k=>k.start>=cue.frame&&
    k.start+k.fadeIn+k.hold+k.fadeOut<=cue.carryEnd),'姿势必须在交接后生效，最后持有时归零')
  check(['x','y','z'].every(k=>Math.fround(prop.rotation[k])===prop.rotation[k]),
    '保留道具原角度，请先校准工程的旋转精度')
  return {cueId,propId:cue.prop,rotation:prop.rotation,receiver:keys}
}
export function previewRetreat(doc,edit){
  return previewAngle(doc,nativeEdit(doc,edit))
}
export async function trialCopy(original,{source,edit}){
  const input=await readPack(original)
  check(input.signature===source,'接收者采样后工程发生变化')
  return angleCopy(original,{source,edit:nativeEdit(input.doc,edit)})
}
export async function reviewedRetreatCopy(original,plan,audit){
  check(audit?.source===plan.source&&audit.copy===plan.copy&&audit.clear===true&&audit.rewind===true&&
    audit.giverAndPropExact===true&&audit.focusPassed===true&&audit.intervals===audit.frames-1&&audit.flags?.length===0,
    '缺少完整复核，或接收动作尚未通过')
  const output=await trialCopy(original,plan)
  check(await sha(output)===audit.copy,'复核后的姿势键已经改变')
  return output
}
export {undoAngle as undoRetreat}
