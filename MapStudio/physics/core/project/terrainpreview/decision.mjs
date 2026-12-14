// Join measured surfaces, between-frame inspection and replay of the same take.
// A clean surface test never approves an edit by itself.
export function reviewTrial(candidate,measured,intervals){
  const invalid=()=>{throw Error('作品、逐面检查和帧间证据不符')}
  const r=candidate?.result
  if(!r||candidate.status!=='preview'||!Array.isArray(candidate.reasons)||!Number.isSafeInteger(r.frames)||r.frames<2||
    typeof candidate.candidate!=='string'||!candidate.candidate||measured?.source!==candidate.candidate||
    r.digest!==candidate.replay||typeof r.digest!=='string'||!r.digest||
    measured.mode!=='preview'||candidate.mm!==measured.mm||!Number.isFinite(candidate.mm)||
    !Number.isFinite(measured.horizontalMM)||!Number.isFinite(r.boxTravel)||Math.abs(measured.horizontalMM-r.boxTravel)>.01||
    !Array.isArray(intervals)||intervals.length!==r.frames-1||!Array.isArray(measured.overlap)||
    !Number.isFinite(measured.closest?.gapMM)||!Array.isArray(r.hitTicks))invalid()
  const between=[],unknown=[],whole=new Set(measured.overlap)
  for(const [tick,row] of intervals.entries()){
    if(row?.tick!==tick||!Array.isArray(row.rows)||!Number.isSafeInteger(row.checks)||row.checks<row.rows.length)invalid()
    for(const event of row.rows){
      if(![event.start,event.end,event.between].every(v=>[-1,0,1].includes(v)))invalid()
      if(event.start===1)whole.add(tick)
      if(event.end===1)whole.add(tick+1)
      if(event.between===1)between.push(tick)
      if(Math.min(event.start,event.end,event.between)<0)unknown.push(tick)
    }
  }
  const reasons=[...candidate.reasons]
  if(whole.size||measured.closest.gapMM<=0)reasons.push('画面中仍有相交或接触')
  if(between.length)reasons.push('相邻帧之间出现相交')
  if(unknown.length)reasons.push('相邻帧之间有未决区间')
  const sorted=s=>[...new Set(s)].sort((a,b)=>a-b)
  return {status:'preview',mm:candidate.mm,minimumMM:measured.closest.gapMM,whole:sorted(whole),
    between:sorted(between),unknown:sorted(unknown),hits:r.hitTicks.length,
    horizontalMM:measured.horizontalMM,reasons,requiresReview:reasons.length>0}
}
