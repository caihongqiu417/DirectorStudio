// Timeline-only post-exchange edit. The host separately validates the plan's
// package digest against the previously approved pre-exchange version.
export function receiverPreview(doc, edits) {
  if (!Array.isArray(edits) || edits.length !== 1)
    throw new Error('每次只核对一个接收手姿势')
  const result = structuredClone(doc)
  const {actor,side,cueId,key} = edits[0]
  const cue = result.handoffs?.find(h=>h.id===cueId)
  const subject = result.actors?.find(a=>a.id===actor)
  if (!subject || !cue || !cue.missOnPurpose || actor!==cue.receiver || actor===cue.giver ||
      side!==cue.receiverHand || !['Left','Right'].includes(side))
    throw new Error('只能调整本次落空的接收手')
  const {id,start,fadeIn,hold,fadeOut,weight,joints}=key
  if (!/^[a-f0-9]{32}$/.test(id) || result.actors.some(a=>a.poses?.some(p=>p.id===id)))
    throw new Error('姿势编号无效或已经存在')
  if (![start,fadeIn,hold,fadeOut,cue.frame,cue.carryEnd].every(Number.isSafeInteger) ||
      start<=cue.frame || fadeIn<1 || hold<1 || fadeOut<1 ||
      start+fadeIn+hold+fadeOut>Math.min(cue.carryEnd,result.duration) ||
      !Number.isFinite(weight) || weight<=0 || weight>1)
    throw new Error('姿势须在交接后缓入并在最后持有帧前归零')
  const j=joints?.[0]
  if (!Array.isArray(joints) || joints.length!==1 || j?.joint!==side+'Hand' ||
      j.delayFrames!==0 || !Array.isArray(j.curve) || j.curve.length ||
      !['x','y','z'].every(k=>Number.isFinite(j.degrees?.[k])))
    throw new Error('仅允许接收手腕的标准缓动姿势')
  subject.poses ??= []
  subject.poses.push(structuredClone(key))
  return result
}
