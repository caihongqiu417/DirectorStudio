// Shared by stage blocking and the acting layer. Cue times are in seconds.
const clamp=x=>Math.min(1,Math.max(0,x))
export const outcomes=['unknown','miss','block','hit']
const choices={speak:'talk',listen:'ready',skill:'cast',approach:'drive',guard:'brace',retreat:'evade',react:'impact'}
const allKinds=new Set([...Object.values(choices),'charge'])
export function directing(take,c){
  const d=c.frames/take.fps
  const raw=c.director||{}
  const skill=take.library?.find(s=>s.id===c.skill)
  const kind=allKinds.has(raw.kind)?raw.kind:choices[c.action]||'talk'
  const explicit=Number.isFinite(raw.release)?raw.release:skill?.release
  const release=Number.isFinite(explicit)?Math.max(0,Math.min(d,explicit)):
    (kind==='drive'?.56:kind==='cast'?.48:.55)*d
  const arrival=Number.isFinite(raw.arrival)?Math.max(release,Math.min(d,raw.arrival)):Math.max(release,Math.min(.78*d,release+Math.min(.4,.21*d)))
  const result=outcomes.includes(raw.result)?raw.result:'unknown'
  const strength=Number.isFinite(raw.strength)?clamp(raw.strength):1
  const side=raw.side===1?1:-1
  const movement={}
  if(take.genre==='fantasy')for(const name of ['leap','down']){
    if(typeof raw[name]==='boolean')movement[name]=raw[name]
  }
  if(take.genre==='fantasy'&&c.skill&&raw.source!=='host'&&result==='block'&&raw.warded===true)
    movement.warded=true
  return {kind,result,release,arrival,strength,side,...movement,source:raw.source==='host'?'host':'stage'}
}
