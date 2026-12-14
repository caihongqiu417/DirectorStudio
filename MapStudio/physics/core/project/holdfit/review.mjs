import {verifyGap,contactPhases} from '../releaseaudit/index.mjs'
import {previewHold} from './index.mjs'

const sub=(a,b)=>a.map((v,i)=>v-b[i])
const add=(a,b)=>a.map((v,i)=>v+b[i])
const diff=a=>a.slice(1).map((v,t)=>sub(v,a[t]))
const norm=v=>Math.hypot(...v)
const mm=x=>1000*norm(x)
const vector=v=>Array.isArray(v)&&v.length===3&&[...v].every(Number.isFinite)
const must=(x,msg)=>{if(!x)throw Error(msg)}
function peak(points,start,end,degree) {
  let values=points
  for(let i=0;i<degree;i++)values=diff(values)
  const series=values.map((v,i)=>({tick:i+degree,mm:mm(v)}))
  return series.slice(start,end-degree+1).reduce((a,b)=>!a||a.mm<b.mm?b:a,null)
}
function metrics(v,start,end) {
  return {step:peak(v,start,end,1),second:peak(v,start,end,2),third:peak(v,start,end,3)}
}

export function reviewHold(plan,scan) {
  must(plan?.schema==='cine/hold-fit@1'&&plan.previewOnly===true&&scan?.schema==='cine/hold-scan@1'&&scan.previewOnly===true,
    '仅支持平移预览')
  must(scan.copy===plan.copy&&scan.states===plan.states&&scan.original===plan.vertices&&scan.model==='linear'&&
    scan.orientation==='fixed'&&scan.motion==='translation','作品或几何依据不符')
  const n=plan.duration
  must(n===plan.frames.length&&n===scan.rows.length&&scan.intervals.length===n-1,'缺帧或缺少帧间复核')
  const changed=[]
  let count=0
  for(let t=0;t<n;t++) {
    const f=plan.frames[t],r=scan.rows[t]
    must(f.tick===t&&r.tick===t&&vector(r.position)&&vector(r.candidate)&&vector(r.delta),'位姿缺失')
    const target=previewHold(plan,{copy:plan.copy,prop:plan.prop,tick:t,position:r.position})
    must(mm(sub(target,r.candidate))<.001&&mm(sub(r.delta,sub(r.candidate,r.position)))<1e-8,'平移与实测重算不一致')
    const gaps=Object.values(r.distances)
    must(gaps.length===10&&gaps.every(m=>m.pairs===0),'四手或道具有相交或漏测')
    for(const m of gaps)verifyGap(m)
    if(f.active)must(r.skinAfter>0&&r.skinAfter<1.5,'未回到近触范围')
    if(norm(f.delta)>0) {
      changed.push(t)
      must(r.skinAfter===r.distances.giver.mm&&r.skinAfter>=plan.marginMm-.001,'安全余量不足')
      must(r.padAfter<=r.padBefore+.001&&r.guideAfter<=r.guideBefore+.001,'掌垫或握点误差增大')
    }
    if(t===0)continue
    const link=scan.intervals[t-1]
    must(link.tick===t-1&&link.flags===0&&Number.isSafeInteger(link.checks)&&link.checks>=0,'存在帧间碰撞或未决')
    count+=link.checks
    if(norm(f.delta)>0||norm(plan.frames[t-1].delta)>0) {
      for(const key of ['giver','receiver','hands']) {
        const event=link.thresholds?.[key]
        must(event&&['outside','thresholds'].includes(event.status)&&!event.witness&&!event.unresolved?.length,
          '帧间间隙无法确认')
      }
    }
  }
  must(changed.length>0&&JSON.stringify(changed)===JSON.stringify(scan.changed),'变化区间不一致')
  const lo=changed[0]-1,hi=changed.at(-1)+1
  must(lo>=0&&hi<n&&hi-lo>=3,'缺少接续帧')
  const prior=scan.rows.map(r=>r.position)
  const corrected=scan.rows.map(r=>r.candidate)
  const delta=scan.rows.map(r=>r.delta)
  const motion={
    before:metrics(prior,lo,hi),after:metrics(corrected,lo,hi),
    onlyNearest:metrics(prior.map((p,t)=>add(p,plan.frames[t].axial)),lo,hi),
    offset:metrics(delta,lo,hi),direct:metrics(plan.frames.map(r=>r.direct),lo,hi)
  }
  for(const [k,v] of Object.entries(motion.before))must(motion.after[k].mm<=v.mm+.001,'道具运动差分峰值增大')
  const phases=contactPhases(scan.rows.map(r=>r.distances.giver))
  must(!phases.unknown.length&&phases.frames.slice(lo,hi+1).every(f=>f.near),'近触中断或未决')
  return {copy:plan.copy,previewOnly:true,changed,window:[lo,hi],motion,peakOffset:peak(delta,lo,hi,0),
    intervals:scan.intervals.length,checks:count,near:phases.near,leave:phases.leave,
    rows:changed.map(t=>{
      const {tick,skinBefore,skinAfter,padBefore,padAfter,guideBefore,guideAfter}=scan.rows[t]
      return {tick,skinBefore,skinAfter,padBefore,padAfter,guideBefore,guideAfter,deltaMm:delta[t].map(x=>x*1000)}
    })}
}

// Verify against an independent host-owned digest before exposing the preview.
export async function openHoldPreview(binding,currentCopy,planBytes,scanBytes) {
  const trusted=structuredClone(binding)
  must(currentCopy===trusted.copy,'当前工程已变更')
  async function decode(bytes,expected) {
    must(bytes instanceof Uint8Array,'请传入原始字节')
    const buffer=Uint8Array.from(bytes)
    const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',buffer))
    must(Array.from(digest,b=>b.toString(16).padStart(2,'0')).join('')===expected,'数据摘要不符')
    return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(buffer))
  }
  const [plan,scan]=await Promise.all([decode(planBytes,trusted.plan),decode(scanBytes,trusted.scan)])
  must(plan.copy===currentCopy&&scan.plan===trusted.plan&&scan.candidate===trusted.candidate,'采样与候选不匹配')
  const review=reviewHold(plan,scan)
  return Object.freeze({review,prop:plan.prop,at(inputs){return previewHold(plan,inputs)}})
}
