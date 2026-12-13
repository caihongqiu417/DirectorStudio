import {savePackage} from '../browser.mjs'
import {sha} from '../pack.mjs'

// A new placement may have exactly the same number of frames and a
// completely different response. Only the measured copy gets skin labels.
export function annotateSkin(cache,records,copy){
  const proof=records.find(r=>r.copy===copy)
  if(!proof){
    cache.diagnostics.push('当前摆放尚未实测蒙皮')
    return
  }
  const {tick,minimum,pairs,fps,frames}=proof
  const valid=t=>Number.isSafeInteger(t)&&t>=0&&t<frames
  if(!/^[0-9a-f]{64}$/.test(copy)||!valid(tick)||!Number.isFinite(minimum)||minimum<0||
     cache.fps!==fps||cache.frames.length!==frames||!Array.isArray(pairs)||
     pairs.some(([t,count],i)=>!valid(t)||!Number.isSafeInteger(count)||count<=0||i&&pairs[i-1][0]>=t)||
     pairs.length&&minimum!==0)throw Error('请重新实测当前作品的可见表面')
  for(const [t,count] of pairs){
    const f=cache.frames[t]
    f.flags[5]=true
    f.flags[19]=true
    f.details.push('蒙皮与道具相交 '+count+' 对面')
  }
  cache.skin={minimum,tick,hits:pairs.length}
}
export async function inspectSkin(project,cache){
  const n=project?.native
  if(n?.kind!=='contact'||!n.active||!n.fitted)return
  if(!n.fitChecks?.length){
    cache.diagnostics.push('当前摆放尚未实测蒙皮')
    return
  }
  annotateSkin(cache,n.fitChecks,await sha(await savePackage(project,cache)))
}
