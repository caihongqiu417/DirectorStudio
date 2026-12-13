// Interval evidence comes from the final skinned meshes of an independently
// reopened copy. Recreate the would-be archive in memory, without exporting it.
import {savePackage} from './browser.mjs'
import {sha} from './pack.mjs'
import {sweepRows} from './sweep/rows.mjs'

export function annotateIntervals(record,copy,cache){
  if(record?.model!=='linear-corresponding-vertices')throw Error('请检查帧间采样方法')
  const rows=sweepRows(record,copy,cache.fps,cache.frames.length)
  if(rows.at(-1).uncertain||rows.some(({tick,pairs,handPairs})=>{
    const f=cache.frames[tick]
    return f.tick!==tick||f.flags.length!==16||((pairs||handPairs)&&!f.flags[5])
  }))throw Error('整帧和帧间记录不一致，请重新采样')
  let issues=0
  for(const {tick,nextPairs,nextHandPairs,uncertain} of rows){
    const f=cache.frames[tick]
    f.flags.push(!!nextPairs,!!nextHandPairs,!!uncertain)
    if(!nextPairs&&!nextHandPairs&&!uncertain)continue
    issues++
    const notes=[]
    if(nextPairs)notes.push('手与道具相交 '+nextPairs+' 对面')
    if(nextHandPairs)notes.push('两手相交 '+nextHandPairs+' 对面')
    if(uncertain)notes.push('仍有待查项')
    f.details.push('第 '+tick+'→'+(tick+1)+' 帧，按顶点直线移动估算，'+notes.join('，'))
  }
  cache.intervals={total:rows.length-1,issues}
}

export async function inspectIntervals(project,cache){
  if(!project?.native?.review)return
  const signature=await sha(await savePackage(project,cache))
  annotateIntervals(project.native.review,signature,cache)
}
