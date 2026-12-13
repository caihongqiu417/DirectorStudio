import {nodeSchema,type NewNode,type XZ,type XYZ} from './model.js'
import {dist,horizontal,v3} from './geometry.js'
import {placeFootprint,snapPlacement,type PlacementMode} from './placement.js'
import {settle,type Contact,type PlacementSize,type Support} from './support.js'
import {toSupport,supportSurfaces} from './rest.js'
import {checkRest} from './arrange.js'
import type {Compiled} from './compiler.js'

export type PlacementInput={
  /** Identity, geometry, scale and upright rotation. The hit supplies position. */
  piece:Pick<NewNode,'id'|'name'|'body'|'scale'|'rotation'|'tint'>
  hit:Contact
  mode:PlacementMode
  step:number
  /** Offset above the support, in metres. */
  lift:number
}
export type PlacementProbe=(hit:Contact,size:PlacementSize)=>Support
export type SurfaceProbe=(point:XZ,ceiling:number)=>Contact|undefined

/** A preview is a query. Use its node in an insert op only after a click.
 * A host may probe visible triangles to supplement the portable floor query.
 * Support and clearance are checked at the snapped position, never before it. */
export function planPlacement(site:Compiled,{piece,hit,mode,step,lift}:PlacementInput,
  probe:PlacementProbe=(h,size)=>settle(site,h,size),surface?:SurfaceProbe){
  if(!Number.isFinite(lift))throw Error('请设置放置高度。')
  const first=nodeSchema.parse({...piece,position:v3(horizontal(hit.point))})
  const {body,scale,rotation}=first
  if(!['prop','building','shape','light'].includes(body.kind)||rotation[0]||rotation[2])
    throw Error('请用直立的物件进行放置。')
  const yaw=rotation[1],size=placeFootprint(site,first)
  const item=body.kind==='prop'?site.library.get(body.asset):undefined
  const variant=body.kind==='prop'?body.variant:undefined
  const box=item?.bounds?.length?item.bounds[(variant??0)%item.bounds.length]:undefined
  const target=hit.id?site.byId.get(hit.id):undefined
  // The tabletop has its own local frame. A world grid could otherwise pull
  // the object over the rim without moving the pointer off the table.
  const onHost=item&&target&&supportSurfaces(target,site.library).length
  const snapped=snapPlacement(site,first,onHost?'free':mode,step)
  const xz=horizontal(snapped.node.position)
  const moved=dist(xz,horizontal(hit.point))>1e-6
  const floor=site.ground.floor(xz,hit.point[1],.025)
  const measured=moved&&!item?surface?.(xz,Math.max(floor,hit.point[1])+.025):undefined
  const y=moved?(measured?.point[1]??(item&&hit.id?hit.point[1]:floor)):hit.point[1]
  const at={...hit,point:v3(xz,y)}
  let support:Support={point:at.point,shift:0}
  if(item&&body.kind==='prop'){
    const ratio=(body.height??item.height)/item.height
    const height=item.height*ratio*scale[1]
    const bounds=scale[0]===scale[1]&&scale[1]===scale[2]?item.bounds:item.bounds?.map(b=>({
      ...b,width:b.width*scale[0]/scale[1],depth:b.depth*scale[2]/scale[1]}))
    support=probe(at,{radius:item.radius*ratio*Math.max(scale[0],scale[2]),height,bounds,variant,yaw})
  }
  const parent=support.id?site.byId.get(support.id):undefined
  const p=horizontal(support.point)
  const onTop=item&&box&&parent&&parent.sample===undefined&&supportSurfaces(parent,site.library).length?parent:undefined
  const rest=lift===0?onTop:undefined
  const origin:XYZ=v3(p,support.point[1]+lift-(onTop?size.low:0))
  const node=nodeSchema.parse(rest?{...first,rest:rest.id,snap:'absolute',position:toSupport(rest,origin,site.library),
    rotation:[0,yaw-rest.rotation[1],0]}:{...first,position:v3(p,origin[1]-site.ground.height(p))})
  if(rest)checkRest(rest,node,site.library,site.world.nodes)
  const shifted=support.shift>1e-5
  const hint=shifted?'为放稳移开了 '+support.shift.toFixed(2)+' 米':
    rest?'跟随'+rest.name:parent?'仅放在此处，不随下方物件移动':snapped.hint
  return {node,hint,guide:{origin,yaw,...size,guide:shifted?undefined:snapped.guide}}
}
