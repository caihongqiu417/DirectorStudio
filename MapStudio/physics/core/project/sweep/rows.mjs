// Runtime consumes diagnostics only after matching the editable archive.
export function sweepRows(record,copy,fps,duration){
  const natural=n=>Number.isSafeInteger(n)&&n>=0
  if(record?.schema!=='cine/sweep@1'||record.copy!==copy||!/^[a-f0-9]{64}$/.test(copy)||
    fps!==record.fps||!(fps>0)||!natural(duration)||!duration||
    !Array.isArray(record.rows)||record.rows.length!==duration||!Array.isArray(record.events))
    throw new Error('帧间检查与当前工程或帧率不符')
  const totals=record.rows.map(()=>[0,0])
  for(const e of record.events){
    if(!natural(e.tick)||e.tick>=duration-1||!natural(e.count)||!e.count||
       !Number.isFinite(e.first)||!Number.isFinite(e.last)||e.first<=0||e.last>=1||e.first>e.last||
       typeof e.a!=='string'||typeof e.b!=='string'||typeof e.left!=='string'||typeof e.right!=='string'||
       typeof e.handPair!=='boolean')throw new Error('缺少帧间接触证据')
    totals[e.tick][Number(e.handPair)]+=e.count
  }
  return record.rows.map((r,tick)=>{
    if(r.tick!==tick||![r.pairs,r.handPairs,r.nextPairs,r.nextHandPairs,r.uncertain].every(natural)||
       r.nextPairs!==totals[tick][0]||r.nextHandPairs!==totals[tick][1])
      throw new Error('帧间计数不完整')
    return {...r}
  })
}
