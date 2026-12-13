import type {Entity} from '../../sdk/model.js'
import type {ScoreEvent} from './schema.js'

/** Score 以第 0 帧作为世界位置。SDK 的普通技能需要首发快照。先判定时刻再筛人。 */
export function releaseSnapshot<T extends Entity>(actors:T[],seconds:number):T[]{
  if(!Number.isFinite(seconds)||seconds<0)throw RangeError('等待时间无效')
  return actors.map(a=>({...a,pos:{
    x:a.pos.x+seconds*a.velocity.x,y:a.pos.y+seconds*a.velocity.y,z:a.pos.z+seconds*a.velocity.z
  }}))
}

/** 仅映射传入节点已选中的实体。把友方单列给表现宿主，不改 team，不伪造 SDK 命中。 */
export function mapTargets(actors:Pick<Entity,'team'|'id'|'immune'>[],events:readonly ScoreEvent[],node:string,frame:number,
  audience:'others'|'opponents'){
  const byId=new Map(actors.map(a=>[a.id,a])),caster=actors[0]
  if(!caster||byId.size!==actors.length)throw Error('请提供唯一演员，第一位为施法者')
  const seen=new Set<number>(),targets:number[]=[],movementTargets:number[]=[],friendlyCues:number[]=[]
  for(const e of events){
    if(e.frame!==frame||e.node!==node||e.channel!=='trajectory'||seen.has(e.target))continue
    seen.add(e.target)
    const a=byId.get(e.target)
    if(!a)throw Error('找不到对应的演员')
    if(a===caster||a.immune)continue
    if(a.team!==caster.team)movementTargets.push(a.id)
    else if(audience==='others')friendlyCues.push(a.id)
    else continue
    targets.push(a.id)
  }
  return {targets,movementTargets,friendlyCues}
}
