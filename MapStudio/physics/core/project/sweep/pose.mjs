import {preview} from '../early/candidate.mjs'
import {receiverPreview} from '../early/receiver.mjs'

// Additive preview. No changes to the approved pose keys, cue or release.
export function sweepPreview(doc,edits){
  if(!Array.isArray(edits)||!edits.length)throw Error('没有可预览的帧间避让')
  let output=doc
  const windows=new Map()
  for(const edit of edits){
    const {actor,side,cueId,key}=edit
    const cue=doc.handoffs?.find(h=>h.id===cueId)
    if(!cue?.missOnPurpose||actor!==cue.receiver||side!==cue.receiverHand||actor===cue.giver)
      throw Error('帧间避让只允许调整本次落空的接收手')
    const {start,fadeIn,hold,fadeOut}=key
    const end=start+fadeIn+hold+fadeOut-1
    const occupied=windows.get(actor)??[]
    if(fadeIn<1||fadeOut<1||occupied.some(([a,b])=>a<=end&&start<=b))
      throw Error('姿势需要独立的缓入缓出窗口')
    const apply=start<cue.frame?preview:receiverPreview
    output=apply(output,[edit])
    occupied.push([start,end])
    windows.set(actor,occupied)
  }
  return output
}
