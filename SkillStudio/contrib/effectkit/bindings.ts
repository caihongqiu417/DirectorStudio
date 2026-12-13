import type {FxPoint} from './document.js'
import type {FxAnchors,FxTransform} from './runtime.js'

// 只依赖宿主帧的必要字段，SDK 可独立打包。
type Shot={id:number;pos:FxPoint;trail:readonly FxPoint[]}
export interface FxCast {
  fps:number;release:number;interval:number
  actors:readonly {id:number;pos:FxPoint}[]
  aim:FxPoint;hand:FxPoint;yaw:number;left?:FxPoint;right?:FxPoint
  targetId?:number
  frame:{
    shots:readonly Shot[];tails?:readonly Shot[]
    contacts:readonly {shot:number;target:number;pos:FxPoint;time:number;secondary?:boolean}[]
    motion?:readonly {target:number;pos:FxPoint}[]
  }
  at?:(name:string,id:number,frame:number)=>FxTransform|undefined
}
export function castAnchors(c:FxCast):FxAnchors{
  const {frame,actors,fps,yaw}=c
  if(!actors.length)throw Error('需要施法者')
  const current=(id:number)=>frame.motion?.find(m=>m.target===id)?.pos??actors.find(a=>a.id===id)?.pos
  const target=c.targetId??actors[1]?.id
  const socket=(name:string,id:number,pos?:FxPoint)=>pos&&({id,pos,yaw,
    at:c.at?(f:number)=>c.at!(name,id,f):undefined})
  const caster=actors[0].id
  const shot=(s:Shot)=>({...socket('shot',s.id,s.pos)!,trail:s.trail,startFrame:(c.release+c.interval*s.id)*fps})
  const contact=(hit:FxCast['frame']['contacts'][number])=>({
    id:hit.shot+'_'+hit.target,pos:hit.pos,yaw,startFrame:hit.time*fps
  })
  return {
    hand:socket('hand',caster,c.hand),left:socket('left',caster,c.left),right:socket('right',caster,c.right),
    feet:socket('feet',caster,current(caster)),aim:{pos:c.aim,yaw},
    target:target===undefined?undefined:socket('target',target,current(target)),
    shot:frame.shots.map(shot),trail:[...frame.shots,...(frame.tails??[])].map(shot),
    contact:frame.contacts.filter(h=>h.target>0&&!h.secondary).map(contact),
    secondary:frame.contacts.filter(h=>h.target>0&&h.secondary).map(contact),
    miss:frame.contacts.filter(h=>h.target<=0).map(contact)
  }
}
