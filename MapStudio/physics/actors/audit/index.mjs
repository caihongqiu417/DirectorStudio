import {joints,dynamics,placement,feet,sides} from './motion.mjs'
import {boxes} from './boxes.mjs'
import {spheres} from './spheres.mjs'

const defaults={bone:.001,ground:.001,slip:.005,contact:.003,target:.005,air:.04,
  hip:.1,speed:1,acceleration:20,bend:.2,overlap:.001,edge:.01}

function validate(ok,message) {
  if (!ok) throw new TypeError(message)
}

// One actor, one continuous sequence of zero-based work frames. No writes or solver imports.
export function auditTake(take,options={}) {
  const {fps,actors,raw,config={}}=take
  validate(Number.isFinite(fps) && fps>0,'Invalid fps')
  validate(Array.isArray(raw) && raw.length && Array.isArray(actors) && raw.length===actors.length,'Frame count mismatch')
  const actorId=actors[0]?.id
  validate(typeof actorId==='string' && actorId.length,'Missing actor id')
  const solved=actors.map(a=>a?.joints)
  for (let i=0;i<raw.length;i++) {
    validate(actors[i]?.id===actorId,'Actor changed at '+i)
    for (const rows of [raw,solved]) for (const k of joints) {
      const p=rows[i]?.[k]
      validate(Array.isArray(p) && p.length===3 && [0,1,2].every(n=>Number.isFinite(p[n])),
        (rows===raw?'raw':'actors')+'['+i+'].'+k+' requires XYZ')
    }
  }
  const track=config.tracks?.[actorId], contacts=track?.contacts??[]
  for (const {start,end,kind,side} of contacts) {
    validate(Number.isInteger(start) && Number.isInteger(end) && start>=0 && end>=start && end<raw.length,'Invalid contact range')
    validate(['foot','hand','seat','back'].includes(kind) && (!['foot','hand'].includes(kind)||sides.includes(side)),'Invalid contact')
  }
  for (const {kind,anchor} of contacts) if (kind==='hand' && anchor!=null)
    validate(Array.isArray(anchor)&&anchor.length===3&&[0,1,2].every(k=>Number.isFinite(anchor[k])),'Invalid hand anchor')
  const {floor=0}=config
  validate(floor===null || Number.isFinite(floor),'Invalid floor')
  if (take.bodies!=null) validate(Array.isArray(take.bodies) && take.bodies.length===raw.length,'Body frame count mismatch')
  for (const group of [config.surfaces??[],config.obstacles??[],...take.bodies??[]]) {
    validate(Array.isArray(group) && group.every(o=>typeof o?.id==='string' && o.id) &&
      new Set(group.map(o=>o.id)).size===group.length,'Invalid or duplicate body id')
  }
  const rig={heel:.08,toe:.035,seat:.08,hand:.035,back:.09,...take.rig,...config.rig,...track?.rig}
  const limits={...defaults,...options.limits}
  for (const [key,v] of Object.entries(limits)) validate(Object.hasOwn(defaults,key) && v>=0 && Number.isFinite(v),'Invalid limit '+key)
  for (const k of ['heel','toe','seat','hand','back']) validate(Number.isFinite(rig[k]) && rig[k]>=0,'Invalid radius '+k)
  const issues=[], ctx={fps,actorId,contacts,floor,rig,limits,issues}
  const motion=dynamics(raw,solved,ctx)
  const hip=placement(raw,solved,motion.bones,ctx)
  const ground=feet(raw,solved,ctx)
  return {actorId,fps,frames:raw.length,floor,limits,...motion,hip,ground,boxes:boxes(take,solved,ctx),
    spheres:spheres(take,solved,ctx),
    issues:issues.sort((a,b)=>a.tick-b.tick)}
}
